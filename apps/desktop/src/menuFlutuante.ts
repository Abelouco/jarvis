// Um menu aberto por vez. A lista encosta no campo: abaixo, ou acima se não couber.
// Largura do campo, no máximo 240 px de altura, com rolagem. Esc, clique fora e outro menu fecham.

type Aberto = { ancora: HTMLElement; menu: HTMLElement; fechar: () => void };

let atual: Aberto | null = null;
let ouvindo = false;

const reduzir = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function garantirOuvinte(): void {
  if (ouvindo) return;
  ouvindo = true;
  document.addEventListener('pointerdown', (e) => {
    if (!atual) return;
    const alvo = e.target as Node | null;
    if (!alvo) return;
    if (!atual.ancora.isConnected) { atual.fechar(); return; }
    if (atual.menu.contains(alvo) || atual.ancora.contains(alvo)) return;
    atual.fechar();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !atual) return;
    e.preventDefault();
    e.stopPropagation();
    atual.fechar();
  }, true);
}

/** Mede a tela e cola o menu no campo, sem cobri-lo. */
export function posicionar(ancora: HTMLElement, menu: HTMLElement): void {
  const r = ancora.getBoundingClientRect();
  const margem = 8;
  const max = 240;
  const largura = Math.max(r.width, 160);
  const esquerda = Math.max(margem, Math.min(r.left, window.innerWidth - largura - margem));
  menu.style.position = 'fixed';
  menu.style.left = `${esquerda}px`;
  menu.style.width = `${largura}px`;
  menu.style.right = 'auto';
  menu.style.bottom = 'auto';
  menu.style.zIndex = '320';
  const precisa = Math.min(menu.scrollHeight || max, max);
  const abaixo = window.innerHeight - r.bottom - margem;
  const acima = r.top - margem;
  const subir = abaixo < Math.min(precisa, 120) && acima > abaixo;
  menu.classList.toggle('mf-acima', subir);
  if (subir) {
    const h = Math.max(80, Math.min(max, acima));
    menu.style.maxHeight = `${h}px`;
    menu.style.top = `${Math.max(margem, r.top - h)}px`;
  } else {
    const h = Math.max(80, Math.min(max, abaixo));
    menu.style.maxHeight = `${h}px`;
    menu.style.top = `${r.bottom + 4}px`;
  }
}

/** Abre este menu e fecha o que estiver aberto. Devolve a função que fecha. */
export function abrirMenu(ancora: HTMLElement, menu: HTMLElement, aoFechar?: () => void): () => void {
  garantirOuvinte();
  if (atual?.menu === menu) {
    posicionar(ancora, menu);
    return atual.fechar;
  }
  if (atual) atual.fechar();
  if (menu.parentElement !== document.body) document.body.append(menu);
  menu.classList.add('mf-menu');
  menu.hidden = false;
  posicionar(ancora, menu);
  const repos = () => { if (atual?.menu === menu) posicionar(ancora, menu); };
  window.addEventListener('resize', repos);
  window.addEventListener('scroll', repos, true);
  let fechado = false;
  const fechar = () => {
    if (fechado) return;
    fechado = true;
    window.removeEventListener('resize', repos);
    window.removeEventListener('scroll', repos, true);
    menu.classList.remove('mf-aberto');
    const acabar = () => {
      menu.hidden = true;
      if (atual?.menu === menu) atual = null;
    };
    if (reduzir()) acabar();
    else window.setTimeout(acabar, 180);
    aoFechar?.();
  };
  atual = { ancora, menu, fechar };
  menu.classList.remove('mf-aberto');
  requestAnimationFrame(() => menu.classList.add('mf-aberto'));
  return fechar;
}

export function fecharMenus(): void {
  atual?.fechar();
}

export function menuAberto(): boolean {
  return !!atual;
}

/** Seta muda o índice; Enter escolhe; Esc fecha. null se a tecla não é do menu. */
export function teclaDoMenu(e: KeyboardEvent, indice: number, total: number): number | 'escolher' | 'fechar' | null {
  if (!total) return null;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    return (indice + 1) % total;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    return (indice - 1 + total) % total;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    return 'escolher';
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    return 'fechar';
  }
  return null;
}

let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Faixa curta no rodapé. `acao` vira um botão (ex.: Desfazer) pelo tempo indicado. */
export function mostrarToast(texto: string, op?: { acao?: string; aoClicar?: () => void; ms?: number }): void {
  toastEl?.remove();
  if (toastTimer) clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'mf-toast';
  el.setAttribute('role', 'status');
  const msg = document.createElement('span');
  msg.textContent = texto;
  el.append(msg);
  if (op?.acao) {
    const sep = document.createElement('span');
    sep.className = 'mf-toast-sep';
    sep.textContent = '·';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mf-toast-acao';
    b.textContent = op.acao;
    b.addEventListener('click', () => {
      el.remove();
      if (toastTimer) clearTimeout(toastTimer);
      op.aoClicar?.();
    });
    el.append(sep, b);
  }
  document.body.append(el);
  toastEl = el;
  requestAnimationFrame(() => el.classList.add('mf-aberto'));
  const ms = op?.ms ?? 2400;
  toastTimer = setTimeout(() => {
    el.classList.remove('mf-aberto');
    const tirar = () => { if (toastEl === el) { el.remove(); toastEl = null; } };
    if (reduzir()) tirar();
    else setTimeout(tirar, 180);
  }, ms);
}
