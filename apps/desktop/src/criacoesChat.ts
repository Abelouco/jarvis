// Imagens e vídeos gerados no chat (Fase 4 · etapa 9). Ficam no bucket privado `criacoes`;
// o vídeo é montado aqui, em memória. Só vão para D:\JARVIS\Criacoes quando o dono
// clica com o botão direito em "Salvar imagem" ou "Salvar vídeo".
import { invoke } from '@tauri-apps/api/core';
import { jarvis } from './jarvis';
import { montarVideo, type CenaVideo } from './montarVideo';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Criacao {
  status: string;
  local_path: string | null;
  prompt: string;
  url?: string;
  blob?: Blob;
  kind?: string;
  roteiro?: unknown;
}
const cache = new Map<string, Criacao>();
const emCurso = new Set<string>();
let fila: Promise<void> = Promise.resolve();

function enfileirar(trabalho: () => Promise<void>) {
  fila = fila.then(trabalho, trabalho);
}

function cenasDoRoteiro(valor: unknown): CenaVideo[] | null {
  if (!valor || typeof valor !== 'object') return null;
  const cenas = (valor as { cenas?: unknown }).cenas;
  if (!Array.isArray(cenas)) return null;
  const out: CenaVideo[] = [];
  for (const cena of cenas) {
    if (!cena || typeof cena !== 'object') continue;
    const narracao = (cena as { narracao?: unknown }).narracao;
    const imagem = (cena as { imagem?: unknown }).imagem;
    if (typeof narracao !== 'string' || typeof imagem !== 'string' || !narracao || !imagem) continue;
    out.push({ narracao, imagem });
  }
  return out.length >= 2 ? out : null;
}

function precisaBuscar(id: string): boolean {
  const c = cache.get(id);
  if (!c) return true;
  if (c.url || c.status === 'erro') return false;
  if (emCurso.has(id)) return false;
  return true;
}

function textoEspera(c: Criacao | undefined): string {
  if (c?.kind === 'video' && (c.status === 'montando' || c.status === 'roteiro')) return 'Montando o vídeo…';
  return 'Gerando…';
}

function htmlUma(id: string): string {
  const c = cache.get(id);
  if (c?.status === 'erro') return `<div class="criacao erro" data-criacao="${esc(id)}">Não gerou</div>`;
  if (c?.url && c.kind === 'video') {
    return `<div class="criacao" data-criacao="${esc(id)}"><video class="criacao-video" src="${esc(c.url)}" controls preload="metadata" title="Botão direito: Salvar vídeo"></video></div>`;
  }
  if (c?.url) {
    return `<div class="criacao" data-criacao="${esc(id)}"><img class="criacao-img" src="${esc(c.url)}" alt="${esc(c.prompt)}" title="Botão direito: Salvar imagem" /></div>`;
  }
  return `<div class="criacao gerando" data-criacao="${esc(id)}"><i></i><span>${textoEspera(c)}</span></div>`;
}

/** Troca o cartão já na tela. A assinatura do chat não inclui o status da criação. */
function pintar(id: string) {
  const el = document.querySelector<HTMLElement>(`.criacao[data-criacao="${CSS.escape(id)}"]`);
  if (!el) return;
  const novo = document.createElement('template');
  novo.innerHTML = htmlUma(id);
  const card = novo.content.firstElementChild;
  if (card) el.replaceWith(card);
}

async function montarUma(id: string, cenas: CenaVideo[]) {
  const item = cache.get(id);
  try {
    const ok = await jarvis.criacoes.assumirMontagem(id);
    if (!ok) return;
    const blob = await montarVideo(
      { cenas },
      (caminho) => jarvis.criacoes.baixarArquivo(caminho),
      (texto) => invoke<ArrayBuffer>('voz_falar', { texto }),
    );
    await jarvis.criacoes.enviarVideo(id, blob);
    if (item) {
      if (item.url) URL.revokeObjectURL(item.url);
      item.status = 'pronta';
      item.kind = 'video';
      item.blob = blob;
      item.url = URL.createObjectURL(blob);
      cache.set(id, item);
    }
    pintar(id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await jarvis.criacoes.falharMontagem(id, msg).catch(() => undefined);
    if (item) {
      item.status = 'erro';
      cache.set(id, item);
    }
    pintar(id);
  } finally {
    emCurso.delete(id);
  }
}

export async function aquecerCriacoes(ids: string[]) {
  const faltam = ids.filter(precisaBuscar);
  if (!faltam.length) return;
  const lista = await jarvis.criacoes.porIds(faltam).catch(() => []);
  await Promise.all(lista.map(async (c) => {
    const item: Criacao = {
      status: c.status, local_path: c.local_path, prompt: c.prompt,
      kind: c.kind === 'video' ? 'video' : 'imagem', roteiro: c.roteiro,
    };
    if (c.kind === 'video' && c.status === 'roteiro') {
      if (emCurso.has(c.id)) {
        item.status = 'montando';
        cache.set(c.id, item);
        return;
      }
      const cenas = cenasDoRoteiro(c.roteiro);
      item.status = 'montando';
      cache.set(c.id, item);
      if (!cenas) {
        item.status = 'erro';
        cache.set(c.id, item);
        void jarvis.criacoes.falharMontagem(c.id, 'Roteiro incompleto.').catch(() => undefined);
        return;
      }
      emCurso.add(c.id);
      enfileirar(() => montarUma(c.id, cenas));
      return;
    }
    if (c.status === 'pronta') {
      const blob = await jarvis.criacoes.baixar(c.id).catch(() => null);
      if (blob) { item.blob = blob; item.url = URL.createObjectURL(blob); }
    }
    cache.set(c.id, item);
    if (item.url) pintar(c.id);
  }));
}

export function htmlCriacoes(ids: { id: string }[]): string {
  if (!ids.length) return '';
  return `<div class="criacoes">${ids.map(({ id }) => htmlUma(id)).join('')}</div>`;
}

/** Criação sob o elemento (para o menu do botão direito). */
export function criacaoSob(el: HTMLElement): { id: string; kind: string } | null {
  const id = el.closest<HTMLElement>('.criacao[data-criacao]')?.dataset.criacao;
  if (!id) return null;
  const c = cache.get(id);
  if (!c?.blob) return null;
  return { id, kind: c.kind === 'video' ? 'video' : 'imagem' };
}

function nomeArquivo(prompt: string, id: string, ext: 'jpg' | 'webm'): string {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const palavras = prompt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 5).join('-') || (ext === 'webm' ? 'video' : 'imagem');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}_${palavras}_${id.slice(0, 5)}.${ext}`;
}

/** Grava a criação em D:\JARVIS\Criacoes e devolve o caminho. */
export async function salvarCriacao(id: string): Promise<string> {
  const c = cache.get(id);
  if (!c?.blob) throw new Error(c?.kind === 'video' ? 'O vídeo ainda não carregou.' : 'A imagem ainda não carregou.');
  const video = c.kind === 'video';
  const bytes = new Uint8Array(await c.blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const caminho = await invoke<string>('pc_salvar_criacao', {
    nome: nomeArquivo(c.prompt, id, video ? 'webm' : 'jpg'),
    base64: btoa(bin),
    pasta: video ? 'videos' : 'imagens',
  });
  c.local_path = caminho;
  await jarvis.criacoes.marcarCaminho(id, caminho).catch(() => undefined);
  return caminho;
}

/** Clique na imagem: abre ampliada, no tamanho original (sem esticar além dele, para não perder qualidade). */
export function ligarCliquesCriacao(raiz: HTMLElement) {
  raiz.addEventListener('click', (e) => {
    const img = (e.target as HTMLElement).closest<HTMLImageElement>('img.criacao-img');
    if (!img) return;
    const fundo = document.createElement('div');
    fundo.className = 'criacao-ampliada';
    fundo.innerHTML = `<img src="${esc(img.src)}" alt="${esc(img.alt)}" />`;
    const fechar = () => { fundo.remove(); removeEventListener('keydown', tecla, true); };
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') fechar(); };
    fundo.addEventListener('click', fechar);
    addEventListener('keydown', tecla, true);
    document.body.appendChild(fundo);
  });
}

/** Aviso verde acima do chat, some em 5 s. */
export function avisarSalva(kind: 'imagem' | 'video' = 'imagem') {
  const ref = document.querySelector<HTMLElement>('#erro-chat');
  if (!ref) return;
  document.querySelector('.aviso-salva')?.remove();
  const el = document.createElement('p');
  el.className = 'aviso-salva';
  el.textContent = kind === 'video'
    ? String.raw`Vídeo salvo em D:\JARVIS\Criacoes\videos` + '\\'
    : String.raw`Imagem salva em D:\JARVIS\Criacoes\imagens` + '\\';
  ref.before(el);
  setTimeout(() => el.remove(), 5000);
}

export function limparCacheCriacoes() {
  for (const c of cache.values()) if (c.url) URL.revokeObjectURL(c.url);
  cache.clear();
}

export async function nosCriacoes(): Promise<{ id: string; importancia: number }[]> {
  const lista = await jarvis.criacoes.listar(60).catch(() => []);
  return lista.filter((c) => c.status === 'pronta').map((c) => ({ id: c.id, importancia: 5 }));
}
