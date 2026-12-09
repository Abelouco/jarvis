import { criarCadeiaMordomo, TIMBRE_MORDOMO } from './timbreMordomo';
import { criarDetectorFala } from './detectorFala';
import { invoke } from '@tauri-apps/api/core';


// ---------- gravar ----------

export interface Gravacao {
  /** Para de gravar e devolve o áudio (ou null se nada foi dito). */
  parar(): Promise<Blob | null>;
  /** Descarta sem enviar. */
  cancelar(): void;
}

interface OpcoesGravar {
  /** Nível da voz de 0 a 1, várias vezes por segundo (o núcleo pulsa com ele). */
  aoNivel?: (nivel: number) => void;
  /** Chamado quando a fala termina sozinha (silêncio depois de falar) ou bate o tempo máximo. */
  aoTerminar?: () => void;
}

export async function gravar({ aoNivel, aoTerminar }: OpcoesGravar = {}): Promise<Gravacao> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  let ctx: AudioContext | null = null;
  try {
    const tipo = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    const novoGravador = () => {
      const gravador = new MediaRecorder(stream, tipo ? { mimeType: tipo, audioBitsPerSecond: 32_000 } : undefined);
      const partes: Blob[] = [];
      gravador.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      return { gravador, partes };
    };
    let { gravador, partes } = novoGravador();
    let inicioBuffer = performance.now();

    // Medidor de volume (para o núcleo e para saber quando a pessoa parou de falar).
    const contexto = new AudioContext();
    ctx = contexto;
    const fonte = contexto.createMediaStreamSource(stream);
    const analisador = contexto.createAnalyser();
    analisador.fftSize = 1024;
    fonte.connect(analisador);
    const amostras = new Float32Array(analisador.fftSize);

    const detector = criarDetectorFala();
    let encerrado = false;
    let quadro = 0;

    const medir = () => {
      if (encerrado) return;
      analisador.getFloatTimeDomainData(amostras);
      let soma = 0;
      for (const v of amostras) soma += v * v;
      const nivel = Math.min(1, Math.sqrt(soma / amostras.length) * 9);
      aoNivel?.(nivel);
      const agora = performance.now();
      if (detector.observar(agora, nivel) !== 'continuar' && aoTerminar) {
        aoTerminar();
        return;
      }
      // Silêncio entre turnos não encerra o modo voz nem cresce indefinidamente na memória.
      // Cada trecho começa com seu próprio cabeçalho WebM e o microfone fica aberto.
      if (!detector.falou() && nivel < 0.09 && agora - inicioBuffer >= 12_000) {
        inicioBuffer = agora;
        try {
          const proximo = novoGravador();
          proximo.gravador.start(250);
          const anterior = gravador;
          gravador = proximo.gravador;
          partes = proximo.partes;
          anterior.ondataavailable = null;
          if (anterior.state !== 'inactive') anterior.stop();
        } catch {
          // Se o WebView não permitir sobreposição, mantém a captura anterior.
        }
      }
      quadro = requestAnimationFrame(medir);
    };
    gravador.start(250);
    quadro = requestAnimationFrame(medir);

    const encerrar = () => {
      encerrado = true;
      cancelAnimationFrame(quadro);
      stream.getTracks().forEach((t) => t.stop());
      void contexto.close().catch(() => {});
    };

    return {
      parar() {
        return new Promise((resolver) => {
          if (gravador.state === 'inactive') {
            encerrar();
            resolver(null);
            return;
          }
          gravador.onstop = () => {
            encerrar();
            const audio = new Blob(partes, { type: gravador.mimeType || 'audio/webm' });
            resolver(detector.falou() && audio.size > 800 ? audio : null);
          };
          gravador.stop();
        });
      },
      cancelar() {
        gravador.onstop = null;
        if (gravador.state !== 'inactive') gravador.stop();
        encerrar();
      },
    };
  } catch (erro) {
    stream.getTracks().forEach((t) => t.stop());
    if (ctx) void ctx.close().catch(() => {});
    throw erro;
  }
}


// ---------- falar ----------

export interface EstadoVoz {
  instalada: boolean;
  firme?: boolean;
  baixando: boolean;
  baixado: number;
  total: number;
  pasta: string;
}

export const estadoVoz = () => invoke<EstadoVoz>('voz_estado');

/** Baixa e instala a voz natural (~85 MB, uma vez só). */
export async function instalarVoz() {
  await invoke<void>('voz_instalar');
  natural = null;
}

let natural: boolean | null = null;
let firme: boolean | null = null;
let aquecimento: Promise<boolean> | null = null;

async function temFirme(): Promise<boolean> {
  if (firme === null) firme = (await estadoVoz().catch(() => null))?.firme === true;
  return firme;
}

/** Pré-carrega o modelo local enquanto o dono está falando, sem esperar para ligar o microfone. */
export function prepararVoz() {
  try { audio(); } catch { /* o Windows ainda pode falar se Web Audio falhar */ }
  if (aquecimento) return;
  aquecimento = temFirme().then(async (tem) => {
    if (!tem) return false;
    try {
      await invoke<void>('voz_preparar_firme');
      return true;
    } catch {
      firme = false;
      return false;
    }
  });
}

async function temVozNatural(): Promise<boolean> {
  if (natural === null) {
    try {
      natural = (await estadoVoz()).instalada;
    } catch {
      natural = false;
    }
  }
  return natural;
}

/** Frases agrupadas em trechos curtos: a primeira sai rápido e as próximas são geradas enquanto ela toca. */
function emFrases(texto: string, usarFirme: boolean): string[] {
  if (usarFirme && texto.trim().length <= 100) return /[\p{L}\p{N}]/u.test(texto) ? [texto.trim()] : [];
  const frases = texto.match(/[^.!?;:]+[.!?;:]*\s*/g) ?? [texto];
  const out: string[] = [];
  let atual = '';
  for (const f of frases) {
    const limite = out.length ? (usarFirme ? 120 : 220) : 90; // o primeiro trecho é menor, para começar a falar logo
    if ((atual + f).length > limite && atual) {
      out.push(atual.trim());
      atual = '';
    }
    atual += f;
  }
  if (atual.trim()) out.push(atual.trim());
  return out.filter((f) => /[\p{L}\p{N}]/u.test(f));
}

let ctx: AudioContext | null = null;
let entrada: AudioNode | null = null;
let analisador: AnalyserNode | null = null;
let fonteAtual: AudioBufferSourceNode | null = null;

function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    const cadeia = criarCadeiaMordomo(ctx);
    analisador = ctx.createAnalyser();
    analisador.fftSize = 512;
    cadeia.saida.connect(analisador).connect(ctx.destination);
    entrada = cadeia.entrada;
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

async function sintetizar(frase: string, usarFirme: boolean): Promise<AudioBuffer> {
  const bytes = await invoke<ArrayBuffer>(usarFirme ? 'voz_falar_firme' : 'voz_falar', { texto: frase });
  return audio().decodeAudioData(bytes);
}

let geracao = 0; // cada falar() novo (ou calar) invalida a fala anterior
let falando = false;

export function estaFalando() {
  return falando;
}

function tocar(buffer: AudioBuffer, aoPulso: (() => void) | undefined, minha: number, usarFirme: boolean): Promise<void> {
  return new Promise((resolver) => {
    const c = audio();
    const fonte = c.createBufferSource();
    fonte.buffer = buffer;
    // Firme sai do motor já equalizado, na velocidade exata da amostra aprovada.
    fonte.playbackRate.value = usarFirme ? 1 : TIMBRE_MORDOMO.playbackRate;
    fonte.connect(usarFirme ? analisador! : entrada!);
    fonteAtual = fonte;
    const amostras = new Float32Array(analisador!.fftSize);
    let ultimoPulso = 0;
    let quadro = 0;
    // O núcleo pulsa nas sílabas mais fortes.
    const medir = () => {
      if (minha !== geracao) return;
      analisador!.getFloatTimeDomainData(amostras);
      let soma = 0;
      for (const v of amostras) soma += v * v;
      const nivel = Math.sqrt(soma / amostras.length) * 6;
      const agora = performance.now();
      if (nivel > 0.25 && agora - ultimoPulso > 170) {
        ultimoPulso = agora;
        aoPulso?.();
      }
      quadro = requestAnimationFrame(medir);
    };
    fonte.onended = () => {
      cancelAnimationFrame(quadro);
      if (fonteAtual === fonte) fonteAtual = null;
      resolver();
    };
    fonte.start();
    quadro = requestAnimationFrame(medir);
  });
}

/** Lê o texto em voz alta. `aoPulso` é chamado no ritmo da fala (o núcleo pulsa junto). */
export function falar(texto: string, aoPulso?: () => void, aoFim?: () => void) {
  calar();
  const minha = ++geracao;
  const terminar = () => {
    if (minha !== geracao) return;
    falando = false;
    aoFim?.();
  };
  falando = true;
  void (async () => {
    let usarFirme = await (aquecimento ?? temFirme());
    const frases = emFrases(texto, usarFirme);
    if (minha !== geracao) return;
    if (!frases.length) return terminar();
    if (!usarFirme && !(await temVozNatural())) return falarWindows(frases, aoPulso, terminar, minha);
    if (minha !== geracao) return;
    let i = 0;
    const sintetizarTrecho = async (frase: string) => {
      try {
        return { buffer: await sintetizar(frase, usarFirme), firme: usarFirme };
      } catch (erro) {
        if (!usarFirme || minha !== geracao) throw erro;
        usarFirme = false;
        firme = false;
        aquecimento = Promise.resolve(false);
        if (!(await temVozNatural()) || minha !== geracao) throw erro;
        return { buffer: await sintetizar(frase, false), firme: false };
      }
    };
    try {
      let proxima = sintetizarTrecho(frases[0]!);
      for (; i < frases.length; i++) {
        const trecho = await proxima;
        if (minha !== geracao) return;
        if (i + 1 < frases.length) {
          proxima = sintetizarTrecho(frases[i + 1]!);
          proxima.catch(() => {}); // a sessão anterior pode ter sido cancelada
        }
        await tocar(trecho.buffer, aoPulso, minha, trecho.firme);
        if (minha !== geracao) return;
      }
      terminar();
    } catch {
      if (minha === geracao) falarWindows(frases.slice(i), aoPulso, terminar, minha);
    }
  })().catch(terminar);
}

// ---- reserva: voz do Windows ----

let vozWindows: SpeechSynthesisVoice | null = null;

/** Voz do Windows em pt-BR; prefere as "naturais" e as masculinas. */
function escolherVozWindows(): SpeechSynthesisVoice | null {
  if (vozWindows) return vozWindows;
  const vozes = speechSynthesis.getVoices().filter((v) => /^pt(-|_)?BR/i.test(v.lang));
  const nota = (v: SpeechSynthesisVoice) =>
    (/natural|online|neural/i.test(v.name) ? 4 : 0)
    + (/antonio|daniel|donato|fabio|humberto|julio|nicolau|valerio/i.test(v.name) ? 2 : 0);
  vozWindows = vozes.sort((a, b) => nota(b) - nota(a))[0] ?? null;
  return vozWindows;
}
if (typeof speechSynthesis !== 'undefined') speechSynthesis.onvoiceschanged = () => { vozWindows = null; };

function falarWindows(frases: string[], aoPulso: (() => void) | undefined, terminar: () => void, minha: number) {
  if (typeof speechSynthesis === 'undefined' || !frases.length || minha !== geracao) return terminar();
  frases.forEach((frase, i) => {
    const u = new SpeechSynthesisUtterance(frase);
    const voz = escolherVozWindows();
    if (voz) u.voice = voz;
    u.lang = voz?.lang ?? 'pt-BR';
    u.rate = 1.05;
    u.pitch = 0.95;
    u.onboundary = (e) => {
      if (minha === geracao && e.name === 'word') aoPulso?.();
    };
    if (i === frases.length - 1) {
      u.onend = terminar;
      u.onerror = terminar;
    }
    speechSynthesis.speak(u);
  });
}

export function calar() {
  geracao++;
  falando = false;
  if (fonteAtual) {
    try {
      fonteAtual.stop();
    } catch {
      /* já tinha parado */
    }
    fonteAtual = null;
  }
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}
