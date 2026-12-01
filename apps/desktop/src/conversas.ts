// Menu de conversas da aba Chat: lista à esquerda, agrupada por dia.
import { agruparConversas } from '@jarvis/core';
import { jarvis } from './jarvis';

const CHAVE = 'jarvis.conversas.recolhida';
let desligarAnterior: (() => void) | null = null;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function recolhidaSalva(): boolean {
  try {
    return localStorage.getItem(CHAVE) === '1';
  } catch {
    return false;
  }
}

export function htmlConversas(): string {
  const recolhida = recolhidaSalva();
  return `
<aside class="cv${recolhida ? ' cv-recolhida' : ''}">
  <div class="cv-topo">
    <button type="button" class="cv-nova">+ Nova conversa</button>
    <button type="button" class="cv-recolher" title="${recolhida ? 'Mostrar conversas' : 'Recolher'}">${recolhida ? '⟩' : '⟨'}</button>
  </div>
  <div class="cv-lista"></div>
</aside>`;
}

export function ligarConversas(vista: HTMLElement, op: { aoTrocar?: () => void } = {}) {
  const aside = vista.querySelector<HTMLElement>('.cv');
  const listaEl = vista.querySelector<HTMLElement>('.cv-lista');
  const nova = vista.querySelector<HTMLButtonElement>('.cv-nova');
  const recolher = vista.querySelector<HTMLButtonElement>('.cv-recolher');
  if (!aside || !listaEl || !nova || !recolher) return;
  const coluna = aside;
  const lista = listaEl;
  const botaoRecolher = recolher;

  let recolhida = aside.classList.contains('cv-recolhida');
  let menuAberto: string | null = null;
  let renomeando: string | null = null;
  let confirmando: string | null = null;
  let assinatura = '';
  let ocupado = false;
  let deNovo = false;

  const trocou = () => op.aoTrocar?.();

  function aplicarRecolhida() {
    coluna.classList.toggle('cv-recolhida', recolhida);
    botaoRecolher.textContent = recolhida ? '⟩' : '⟨';
    botaoRecolher.title = recolhida ? 'Mostrar conversas' : 'Recolher';
    try {
      localStorage.setItem(CHAVE, recolhida ? '1' : '0');
    } catch {
      /* sem armazenamento: só não lembra */
    }
  }

  function itemHtml(c: { id: string; title: string }, atual: string | null): string {
    const bruto = c.title.trim();
    const mostrado = bruto || 'Nova conversa';
    const atualCls = c.id === atual ? ' cv-atual' : '';
    const id = esc(c.id);
    if (renomeando === c.id) {
      return `<li class="cv-item${atualCls} cv-renomeando" data-id="${id}"><input class="cv-input" maxlength="80" value="${esc(bruto)}" aria-label="Novo título" /></li>`;
    }
    if (confirmando === c.id) {
      return `<li class="cv-item${atualCls} cv-confirmando" data-id="${id}"><p class="cv-confirma">Apagar? <button type="button" data-acao="sim">Sim</button> <button type="button" data-acao="nao">Não</button></p></li>`;
    }
    const menu = menuAberto === c.id
      ? `<div class="cv-menu"><button type="button" data-acao="renomear">Renomear</button><button type="button" data-acao="apagar">Apagar</button></div>`
      : '';
    return `<li class="cv-item${atualCls}${menuAberto === c.id ? ' cv-aberto' : ''}" data-id="${id}"${c.id === atual ? ' aria-current="true"' : ''}>
      <div class="cv-linha"><button type="button" class="cv-titulo">${esc(mostrado)}</button><button type="button" class="cv-mais" title="Mais opções">⋯</button></div>
      ${menu}
    </li>`;
  }

  function pintar(itens: { id: string; title: string; updated_at: string }[], atual: string | null) {
    const grupos = agruparConversas(itens);
    lista.innerHTML = grupos.length
      ? grupos.map((g) => `<section class="cv-grupo"><h3 class="cv-rotulo">${esc(g.grupo)}</h3><ul class="cv-itens">${g.itens.map((c) => itemHtml(c, atual)).join('')}</ul></section>`).join('')
      : `<p class="cv-vazio">Nenhuma conversa ainda.</p>`;
    if (renomeando) {
      const input = lista.querySelector<HTMLInputElement>('.cv-input');
      input?.focus();
      input?.select();
    }
  }

  async function desenhar(forcado = false) {
    if (!vista.isConnected) return;
    if (renomeando && !forcado) return;
    if (ocupado) {
      deNovo = true;
      return;
    }
    ocupado = true;
    try {
      do {
        deNovo = false;
        const [lista, atual] = await Promise.all([jarvis.chat.listarConversas(), jarvis.chat.idAtual()]);
        if (!vista.isConnected) return;
        const prox = `${atual ?? ''}|${menuAberto ?? ''}|${renomeando ?? ''}|${confirmando ?? ''}|${lista.map((c) => `${c.id}\t${c.title}\t${c.updated_at}`).join('\n')}`;
        if (prox === assinatura && !forcado) break;
        assinatura = prox;
        pintar(lista, atual);
      } while (deNovo);
    } catch {
      lista.innerHTML = `<p class="cv-vazio">Não consegui carregar as conversas.</p>`;
    } finally {
      ocupado = false;
    }
  }

  nova.onclick = () => {
    menuAberto = null;
    confirmando = null;
    renomeando = null;
    jarvis.chat.novaConversa();
    trocou();
  };
  recolher.onclick = () => {
    recolhida = !recolhida;
    aplicarRecolhida();
  };

  listaEl.onclick = (e) => {
    const alvo = e.target as HTMLElement;
    const item = alvo.closest<HTMLLIElement>('.cv-item');
    if (!item?.dataset.id) return;
    const id = item.dataset.id;
    if (alvo.closest('.cv-mais')) {
      renomeando = null;
      confirmando = null;
      menuAberto = menuAberto === id ? null : id;
      void desenhar(true);
      return;
    }
    const acao = alvo.closest<HTMLButtonElement>('[data-acao]')?.dataset.acao;
    if (acao === 'renomear') {
      menuAberto = null;
      confirmando = null;
      renomeando = id;
      void desenhar(true);
      return;
    }
    if (acao === 'apagar') {
      menuAberto = null;
      confirmando = id;
      void desenhar(true);
      return;
    }
    if (acao === 'sim') {
      confirmando = null;
      renomeando = null;
      menuAberto = null;
      void jarvis.chat.apagarConversa(id).then(() => trocou());
      return;
    }
    if (acao === 'nao') {
      confirmando = null;
      void desenhar(true);
      return;
    }
    if (alvo.closest('.cv-input') || alvo.closest('.cv-confirma')) return;
    if (item.classList.contains('cv-atual')) {
      menuAberto = null;
      confirmando = null;
      void desenhar(true);
      return;
    }
    menuAberto = null;
    confirmando = null;
    renomeando = null;
    void jarvis.chat.abrirConversa(id).then(() => trocou());
  };

  listaEl.addEventListener('keydown', (e) => {
    const input = (e.target as HTMLElement).closest?.('.cv-input');
    if (!(input instanceof HTMLInputElement)) return;
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    const id = input.closest<HTMLElement>('[data-id]')?.dataset.id;
    if (!id) return;
    if (e.key === 'Escape') {
      renomeando = null;
      void desenhar(true);
      return;
    }
    void jarvis.chat.renomearConversa(id, input.value).then((ok) => {
      if (!ok) {
        input.focus();
        return;
      }
      renomeando = null;
      void desenhar(true);
    });
  });

  const fora = (e: MouseEvent) => {
    if (!vista.isConnected || !menuAberto) return;
    const alvo = e.target;
    if (alvo instanceof Element && alvo.closest('.cv')) return;
    menuAberto = null;
    void desenhar(true);
  };
  desligarAnterior?.();
  const sairMudanca = jarvis.aoMudar(() => { void desenhar(); });
  document.addEventListener('click', fora);
  desligarAnterior = () => {
    document.removeEventListener('click', fora);
    sairMudanca();
  };
  void desenhar(true);
}
