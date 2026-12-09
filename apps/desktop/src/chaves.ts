// Assistente das chaves de IA. A chave só existe na memória até o salvar; não vai para o disco.
import { invoke } from '@tauri-apps/api/core';
import type { ServicoChave, StatusChaves } from '@jarvis/core';
import { jarvis } from './jarvis';
import { abrirModal } from './modal';

const PASSOS: { servico: ServicoChave; nome: string; url: string; texto: string }[] = [
  {
    servico: 'groq',
    nome: 'Groq',
    url: 'https://console.groq.com/keys',
    texto: 'Entre, clique em Create API Key e depois em Copy.',
  },
  {
    servico: 'gemini',
    nome: 'Gemini',
    url: 'https://aistudio.google.com/apikey',
    texto: 'Entre com o Google, aceite os termos e clique em Copiar na chave. (União Europeia, Reino Unido ou Suíça: o grátis não vale lá; ative o faturamento no Google.)',
  },
  {
    servico: 'tavily',
    nome: 'Tavily',
    url: 'https://app.tavily.com/home',
    texto: 'Entre e copie a chave que começa com tvly-.',
  },
];

let travado = false;
let aberto = false;
let fechar: (() => void) | null = null;
let raiz: HTMLElement | null = null;
let msg: HTMLParagraphElement | null = null;
let servicoAlvo: ServicoChave | null = null;
let ultimaAuto = '';
let conferindo = false;
let statusAtual: StatusChaves | null = null;

export function chatTravadoPorChaves(): boolean {
  return travado;
}

function aplicarTrava(): void {
  const campo = document.querySelector<HTMLInputElement>('#falar input[name="m"]');
  const micro = document.querySelector<HTMLButtonElement>('#microfone');
  if (campo) campo.disabled = travado;
  if (micro) micro.disabled = travado;
}

/** Groq, Tavily e a chave clássica do Google. */
const PREFIXO_CONHECIDO = /^(gsk_|tvly-|AIza)[A-Za-z0-9_-]+$/;

function pareceChave(texto: string): boolean {
  const c = texto.trim();
  return c.length >= 20 && c.length <= 300 && !/\s/.test(c);
}

function faltaAlguma(st: StatusChaves): boolean {
  return !st.dono && PASSOS.some((p) => {
    const estado = st.servicos[p.servico]?.estado;
    return estado === 'falta' || estado === 'invalida';
  });
}

export function ligarChaves(): void {
  window.addEventListener('jarvis:faltam-chaves', () => {
    travado = true;
    aplicarTrava();
    statusAtual = null;
    void abrirChaves();
  });
  window.addEventListener('focus', () => { void colarSozinho(); });
}

export async function depoisDoLoginChaves(): Promise<void> {
  const st = await jarvis.chaves.status().catch(() => null);
  if (!st) return;
  statusAtual = st;
  travado = faltaAlguma(st);
  aplicarTrava();
  if (travado) await abrirChaves();
}

export async function abrirChaves(): Promise<void> {
  if (!statusAtual) statusAtual = await jarvis.chaves.status().catch(() => null);
  if (statusAtual) {
    travado = faltaAlguma(statusAtual);
    aplicarTrava();
  }
  if (aberto && raiz) {
    pintar();
    return;
  }
  raiz = document.createElement('div');
  raiz.className = 'ch-raiz';
  const controle = abrirModal({
    titulo: 'Suas chaves de IA',
    corpo: raiz,
    travar: () => travado,
  });
  fechar = () => {
    aberto = false;
    const ir = controle.fechar;
    fechar = null;
    raiz = null;
    msg = null;
    ir();
  };
  aberto = true;
  pintar();
}

function pintar(): void {
  if (!raiz) return;
  const st = statusAtual;
  raiz.replaceChildren();
  msg = document.createElement('p');
  msg.className = 'ch-msg';
  raiz.append(msg);
  if (!st) {
    msg.textContent = 'Não consegui ver suas chaves.';
    return;
  }
  if (st.dono) {
    msg.textContent = 'Usando as chaves do servidor.';
    return;
  }
  const lista = document.createElement('div');
  lista.className = 'ch-passos';
  for (const passo of PASSOS) {
    const estado = st.servicos[passo.servico]?.estado ?? 'falta';
    const final = st.servicos[passo.servico]?.final;
    const linha = document.createElement('div');
    linha.className = 'ch-passo';
    const marca = document.createElement('span');
    marca.className = estado === 'ok' ? 'ch-marca ok' : 'ch-marca ruim';
    marca.textContent = estado === 'ok' ? '✓' : '✗';
    const miolo = document.createElement('div');
    const titulo = document.createElement('strong');
    titulo.textContent = passo.nome;
    miolo.append(titulo);
    if ((estado === 'ok' || estado === 'invalida') && final) {
      const f = document.createElement('span');
      f.className = 'ch-final';
      f.textContent = ` …${final}`;
      miolo.append(f);
    }
    const texto = document.createElement('p');
    texto.textContent = passo.texto;
    miolo.append(texto);
    const acoes = document.createElement('div');
    acoes.className = 'ch-acoes';
    const abrir = document.createElement('button');
    abrir.type = 'button';
    abrir.className = 'conta';
    abrir.textContent = 'Abrir página';
    abrir.onclick = () => { void invoke('abrir_link', { url: passo.url }).catch(() => {}); };
    acoes.append(abrir);
    if (estado === 'ok') {
      const trocar = document.createElement('button');
      trocar.type = 'button';
      trocar.className = 'ch-link';
      trocar.textContent = 'Trocar';
      trocar.onclick = () => {
        servicoAlvo = passo.servico;
        if (msg) msg.textContent = `Cole a nova chave do ${passo.nome}.`;
      };
      const remover = document.createElement('button');
      remover.type = 'button';
      remover.className = 'ch-link';
      remover.textContent = 'Remover';
      remover.onclick = () => {
        if (!confirm(`Remover a chave do ${passo.nome}?`)) return;
        void (async () => {
          try {
            await jarvis.chaves.remover(passo.servico);
            await recarregar();
          } catch (e) {
            if (msg) msg.textContent = e instanceof Error ? e.message : 'Não consegui remover.';
          }
        })();
      };
      acoes.append(trocar, remover);
    }
    miolo.append(acoes);
    linha.append(marca, miolo);
    lista.append(linha);
  }
  const campo = document.createElement('input');
  campo.className = 'ch-campo';
  campo.type = 'text';
  campo.placeholder = 'Cole aqui (Ctrl+V)';
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  campo.addEventListener('paste', (e) => {
    const colado = e.clipboardData?.getData('text') ?? '';
    e.preventDefault();
    campo.value = '';
    void tentar(colado, servicoAlvo ?? undefined);
  });
  raiz.append(lista, campo);
}

async function recarregar(): Promise<void> {
  statusAtual = await jarvis.chaves.status().catch(() => statusAtual);
  if (!statusAtual) return;
  const pronto = !statusAtual.dono && PASSOS.every((p) => statusAtual!.servicos[p.servico]?.estado === 'ok');
  travado = faltaAlguma(statusAtual);
  aplicarTrava();
  if (pronto) {
    if (msg) msg.textContent = 'Pronto. O JARVIS está usando as suas chaves.';
    window.setTimeout(() => fechar?.(), 900);
    return;
  }
  servicoAlvo = null;
  pintar();
}

async function tentar(bruto: string, servico?: ServicoChave): Promise<void> {
  let chave = bruto.trim();
  if (!pareceChave(chave) || conferindo) {
    chave = '';
    return;
  }
  conferindo = true;
  if (msg) msg.textContent = 'Conferindo…';
  try {
    await jarvis.chaves.salvar(chave, servico);
    ultimaAuto = `${chave.length}:${chave.slice(-6)}`;
    await recarregar();
  } catch (e) {
    if (msg) msg.textContent = e instanceof Error ? e.message : 'Não consegui conferir a chave.';
  } finally {
    chave = '';
    conferindo = false;
  }
}

async function colarSozinho(): Promise<void> {
  if (!aberto || conferindo || statusAtual?.dono) return;
  let lido = '';
  try {
    lido = await navigator.clipboard.readText();
  } catch {
    return;
  }
  const limpo = lido.trim();
  lido = '';
  // Só formatos conhecidos saem sozinhos (uma senha copiada nunca vai ao servidor por acaso).
  // Chave de outro formato entra pelo campo "Cole aqui".
  if (!pareceChave(limpo) || !PREFIXO_CONHECIDO.test(limpo)) return;
  const marca = `${limpo.length}:${limpo.slice(-6)}`;
  if (marca === ultimaAuto) return;
  ultimaAuto = marca;
  await tentar(limpo, servicoAlvo ?? undefined);
}
