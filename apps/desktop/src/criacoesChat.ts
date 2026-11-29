// Imagens geradas no chat (Fase 4 · etapa 9). Ficam no bucket privado `criacoes`;
// só vão para D:\JARVIS\Criacoes\imagens quando o dono clica com o botão direito em "Salvar imagem".
import { invoke } from '@tauri-apps/api/core';
import { jarvis } from './jarvis';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Criacao { status: string; local_path: string | null; prompt: string; url?: string; blob?: Blob }
const cache = new Map<string, Criacao>();

export async function aquecerCriacoes(ids: string[]) {
  const faltam = ids.filter((id) => !cache.get(id)?.url && cache.get(id)?.status !== 'erro');
  if (!faltam.length) return;
  const lista = await jarvis.criacoes.porIds(faltam).catch(() => []);
  await Promise.all(lista.map(async (c) => {
    const item: Criacao = { status: c.status, local_path: c.local_path, prompt: c.prompt };
    if (c.status === 'pronta') {
      const blob = await jarvis.criacoes.baixar(c.id).catch(() => null);
      if (blob) { item.blob = blob; item.url = URL.createObjectURL(blob); }
    }
    cache.set(c.id, item);
  }));
}

export function htmlCriacoes(ids: { id: string }[]): string {
  if (!ids.length) return '';
  return `<div class="criacoes">${ids.map(({ id }) => {
    const c = cache.get(id);
    if (c?.status === 'erro') return `<div class="criacao erro" data-criacao="${esc(id)}">Não gerou</div>`;
    if (!c?.url) return `<div class="criacao gerando" data-criacao="${esc(id)}"><i></i><span>Gerando…</span></div>`;
    return `<div class="criacao" data-criacao="${esc(id)}">
      <img class="criacao-img" src="${esc(c.url)}" alt="${esc(c.prompt)}" title="Botão direito: Salvar imagem" />
    </div>`;
  }).join('')}</div>`;
}

/** Id da criação sob o elemento (para o menu do botão direito). */
export function criacaoSob(el: HTMLElement): string | null {
  const id = el.closest<HTMLElement>('.criacao[data-criacao]')?.dataset.criacao;
  return id && cache.get(id)?.blob ? id : null;
}

function nomeArquivo(prompt: string, id: string): string {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const palavras = prompt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 5).join('-') || 'imagem';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}_${palavras}_${id.slice(0, 5)}.jpg`;
}

/** Grava a imagem em D:\JARVIS\Criacoes\imagens e devolve o caminho. */
export async function salvarCriacao(id: string): Promise<string> {
  const c = cache.get(id);
  if (!c?.blob) throw new Error('A imagem ainda não carregou.');
  const bytes = new Uint8Array(await c.blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const caminho = await invoke<string>('pc_salvar_criacao', { nome: nomeArquivo(c.prompt, id), base64: btoa(bin) });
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
export function avisarSalva() {
  const ref = document.querySelector<HTMLElement>('#erro-chat');
  if (!ref) return;
  document.querySelector('.aviso-salva')?.remove();
  const el = document.createElement('p');
  el.className = 'aviso-salva';
  el.textContent = String.raw`Imagem salva em D:\JARVIS\Criacoes\imagens` + '\\';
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
