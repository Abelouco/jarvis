// Desenho das imagens geradas no chat (Fase 4 · etapa 9).
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { jarvis } from './jarvis';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const cache = new Map<string, { status: string; local_path: string | null; prompt: string }>();

export async function aquecerCriacoes(ids: string[]) {
  const faltam = ids.filter((id) => !cache.has(id));
  if (!faltam.length) return;
  const lista = await jarvis.criacoes.porIds(faltam).catch(() => []);
  for (const c of lista) cache.set(c.id, c);
}

export function htmlCriacoes(ids: { id: string }[]): string {
  if (!ids.length) return '';
  return `<div class="criacoes">${ids.map(({ id }) => {
    const c = cache.get(id);
    if (!c || c.status === 'gerando' || !c.local_path) {
      return `<div class="criacao gerando" data-criacao="${esc(id)}"><i></i><span>Gerando…</span></div>`;
    }
    if (c.status === 'erro') {
      return `<div class="criacao erro" data-criacao="${esc(id)}">Não gerou</div>`;
    }
    const src = convertFileSrc(c.local_path);
    return `<div class="criacao" data-criacao="${esc(id)}" data-path="${esc(c.local_path)}">
      <img class="criacao-img" src="${esc(src)}" alt="${esc(c.prompt)}" />
      <button type="button" class="criacao-pasta" data-pasta="${esc(c.local_path)}" title="Abrir pasta">abrir pasta</button>
    </div>`;
  }).join('')}</div>`;
}

export function ligarCliquesCriacao(raiz: HTMLElement) {
  raiz.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const pasta = t.closest<HTMLElement>('[data-pasta]')?.dataset.pasta;
    if (pasta) {
      void invoke('pc_abrir', { alvo: pasta.replace(/[^\\/]+$/, ''), tipo: 'caminho' });
      return;
    }
    const img = t.closest('img.criacao-img');
    const path = img?.closest<HTMLElement>('[data-path]')?.dataset.path;
    if (path) void invoke('pc_abrir', { alvo: path, tipo: 'caminho' });
  });
}

export function limparCacheCriacoes() {
  cache.clear();
}

export async function nosCriacoes(): Promise<{ id: string; importancia: number }[]> {
  const lista = await jarvis.criacoes.listar(60).catch(() => []);
  return lista.filter((c) => c.status === 'pronta').map((c) => ({ id: c.id, importancia: 5 }));
}
