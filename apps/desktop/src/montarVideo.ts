// Monta o vídeo do chat em memória (canvas + MediaRecorder). Nada vai para o disco.

export interface CenaVideo {
  narracao: string;
  imagem: string;
}

export interface RoteiroVideo {
  titulo?: string;
  cenas: CenaVideo[];
}

const LADO = 720;
const FPS = 30;
const PAUSA = 0.6;
const FADE = 0.4;
/** 60 MB, o mesmo teto do bucket `criacoes`. */
const LIMITE_BYTES = 62_914_560;
const MSG_VOZ = 'Instale a voz do J.A.R.V.I.S. (botão de voz) para montar vídeos.';

/** Duração de cada cena: narração + pausa (segundos). */
export function duracoesCenas(segundos: number[], pausa: number): number[] {
  return segundos.map((s) => s + pausa);
}

/** Zoom lento de 1,00 no começo a 1,08 no fim da cena. */
export function escalaNoTempo(t: number, duracao: number): number {
  if (!(duracao > 0)) return 1;
  const p = Math.min(1, Math.max(0, t / duracao));
  return 1 + 0.08 * p;
}

/** Item único do menu do botão direito: imagem ou vídeo, nunca os dois. */
export function textoMenuCriacao(kind: string): { rotulo: string; erro: string; aviso: 'imagem' | 'video' } {
  if (kind === 'video') return { rotulo: 'Salvar vídeo', erro: 'Não salvei o vídeo', aviso: 'video' };
  return { rotulo: 'Salvar imagem', erro: 'Não salvei a imagem', aviso: 'imagem' };
}

function pintarImagem(g: CanvasRenderingContext2D, img: ImageBitmap, escala: number, alpha: number) {
  if (alpha <= 0) return;
  const w0 = img.width || 1;
  const h0 = img.height || 1;
  const cobre = Math.max(LADO / w0, LADO / h0);
  const w = w0 * cobre * escala;
  const h = h0 * cobre * escala;
  g.save();
  g.globalAlpha = Math.min(1, alpha);
  g.drawImage(img, (LADO - w) / 2, (LADO - h) / 2, w, h);
  g.restore();
}

function desenharQuadro(g: CanvasRenderingContext2D, imagens: ImageBitmap[], durs: number[], tempo: number) {
  const total = durs.reduce((a, b) => a + b, 0);
  const t = Math.min(Math.max(0, tempo), Math.max(0, total - 0.001));
  let acc = 0;
  for (let i = 0; i < durs.length; i++) {
    const d = durs[i] ?? 0;
    if (t < acc + d || i === durs.length - 1) {
      const local = Math.max(0, t - acc);
      const falta = d - local;
      g.fillStyle = '#000';
      g.fillRect(0, 0, LADO, LADO);
      const atual = imagens[i];
      const prox = imagens[i + 1];
      if (atual && prox && falta < FADE) {
        const p = Math.min(1, Math.max(0, 1 - falta / FADE));
        pintarImagem(g, atual, escalaNoTempo(local, d), 1 - p);
        pintarImagem(g, prox, escalaNoTempo(0, durs[i + 1] ?? d), p);
      } else if (atual) {
        pintarImagem(g, atual, escalaNoTempo(Math.min(local, d), d), 1);
      }
      return;
    }
    acc += d;
  }
}

export async function montarVideo(
  roteiro: RoteiroVideo,
  baixarCena: (caminho: string) => Promise<Blob | null>,
  falarBytes: (texto: string) => Promise<ArrayBuffer>,
): Promise<Blob> {
  const { estadoVoz } = await import('./voz');
  const voz = await estadoVoz();
  if (!voz.instalada) throw new Error(MSG_VOZ);

  const cenas = roteiro.cenas ?? [];
  if (!cenas.length) throw new Error('Roteiro sem cenas.');

  const audioCtx = new AudioContext();
  const imagens: ImageBitmap[] = [];
  const fontes: AudioBufferSourceNode[] = [];
  let rec: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let terminou: Promise<Blob> | null = null;
  try {
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    const falas: AudioBuffer[] = [];
    for (const cena of cenas) {
      const arquivo = await baixarCena(cena.imagem);
      if (!arquivo) throw new Error('Não baixei a imagem da cena.');
      imagens.push(await createImageBitmap(arquivo));
      const bytes = await falarBytes(cena.narracao);
      falas.push(await audioCtx.decodeAudioData(bytes.slice(0)));
    }

    const durs = duracoesCenas(falas.map((f) => f.duration), PAUSA);
    const total = durs.reduce((a, b) => a + b, 0);
    const canvas = document.createElement('canvas');
    canvas.width = LADO;
    canvas.height = LADO;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('Não abri o canvas.');

    const destino = audioCtx.createMediaStreamDestination();
    const inicio = audioCtx.currentTime + 0.05;
    let cursor = inicio;
    for (let i = 0; i < falas.length; i++) {
      const buffer = falas[i];
      if (!buffer) continue;
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(destino);
      src.start(cursor);
      fontes.push(src);
      cursor += durs[i] ?? PAUSA;
    }

    const videoStream = canvas.captureStream(FPS);
    stream = new MediaStream([...videoStream.getVideoTracks(), ...destino.stream.getAudioTracks()]);
    const pedacos: Blob[] = [];
    rec = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp8,opus',
      videoBitsPerSecond: 2_500_000,
    });
    const gravador = rec;
    terminou = new Promise<Blob>((resolve, reject) => {
      gravador.ondataavailable = (ev) => { if (ev.data.size > 0) pedacos.push(ev.data); };
      gravador.onerror = () => reject(new Error('Não montei o vídeo.'));
      gravador.onstop = () => {
        const blob = new Blob(pedacos, { type: 'video/webm' });
        if (blob.size > LIMITE_BYTES) reject(new Error('Vídeo grande demais.'));
        else resolve(blob);
      };
    });
    gravador.start(1000);

    const relogio = performance.now();
    const tetoMs = (total + 5) * 1000;
    await new Promise<void>((resolve) => {
      const quadro = () => {
        const t = audioCtx.currentTime - inicio;
        desenharQuadro(g, imagens, durs, t);
        if (t >= total || performance.now() - relogio > tetoMs) resolve();
        else requestAnimationFrame(quadro);
      };
      quadro();
    });

    await new Promise((r) => setTimeout(r, 200));
    if (gravador.state !== 'inactive') gravador.stop();
    return await terminou;
  } finally {
    if (rec && rec.state === 'recording') {
      void terminou?.catch(() => undefined);
      try { rec.stop(); } catch { /* já parou */ }
    }
    for (const src of fontes) {
      try { src.stop(); } catch { /* já parou */ }
    }
    stream?.getTracks().forEach((tr) => tr.stop());
    for (const img of imagens) img.close();
    await audioCtx.close().catch(() => undefined);
  }
}
