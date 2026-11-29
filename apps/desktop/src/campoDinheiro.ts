// Campo de dinheiro: menu de moeda com bandeira SVG e digitação da direita para a esquerda.
// O valor real fica em data-cents (a menor unidade: centavos no real, ienes no iene). Sem câmbio.
// Bandeiras: flag-icons (MIT), só os 10 SVGs em assets/paises. O Windows não desenha emoji de bandeira.
import { abrirMenu, teclaDoMenu } from './menuFlutuante';

export interface Moeda {
  id: string;
  pais: string;
  simbolo: string;
  nome: string;
}

export const MOEDAS: Moeda[] = [
  { id: 'BRL', pais: 'br', simbolo: 'R$', nome: 'Real' },
  { id: 'USD', pais: 'us', simbolo: 'US$', nome: 'Dólar americano' },
  { id: 'EUR', pais: 'eu', simbolo: '€', nome: 'Euro' },
  { id: 'GBP', pais: 'gb', simbolo: '£', nome: 'Libra esterlina' },
  { id: 'JPY', pais: 'jp', simbolo: '¥', nome: 'Iene' },
  { id: 'CAD', pais: 'ca', simbolo: 'C$', nome: 'Dólar canadense' },
  { id: 'AUD', pais: 'au', simbolo: 'A$', nome: 'Dólar australiano' },
  { id: 'CHF', pais: 'ch', simbolo: 'CHF', nome: 'Franco suíço' },
  { id: 'ARS', pais: 'ar', simbolo: 'AR$', nome: 'Peso argentino' },
  { id: 'CNY', pais: 'cn', simbolo: 'CN¥', nome: 'Yuan' },
];

const BANDEIRA: Record<string, string> = {
  br: new URL('./assets/paises/br.svg', import.meta.url).href,
  us: new URL('./assets/paises/us.svg', import.meta.url).href,
  eu: new URL('./assets/paises/eu.svg', import.meta.url).href,
  gb: new URL('./assets/paises/gb.svg', import.meta.url).href,
  jp: new URL('./assets/paises/jp.svg', import.meta.url).href,
  ca: new URL('./assets/paises/ca.svg', import.meta.url).href,
  au: new URL('./assets/paises/au.svg', import.meta.url).href,
  ch: new URL('./assets/paises/ch.svg', import.meta.url).href,
  ar: new URL('./assets/paises/ar.svg', import.meta.url).href,
  cn: new URL('./assets/paises/cn.svg', import.meta.url).href,
};

const IDS = new Set(MOEDAS.map((m) => m.id));

export function moedaValida(id: string | null | undefined): string {
  const s = (id ?? '').trim().toUpperCase();
  return IDS.has(s) ? s : 'BRL';
}

export function nomeMoeda(id: string): string {
  return MOEDAS.find((m) => m.id === moedaValida(id))?.nome ?? 'Real';
}

export function casasDecimais(moeda: string): number {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: moedaValida(moeda) }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Centavos (menor unidade) -> "R$ 2.500,00" / "US$ 2,500.00" / "€ 2.500,00". */
export function formatarCentavos(centavos: number, moeda: string): string {
  const codigo = moedaValida(moeda);
  const casas = casasDecimais(codigo);
  const n = (Number.isFinite(centavos) ? centavos : 0) / 10 ** casas;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: codigo }).format(n);
}

/**
 * "2500" vira 2500 da moeda (R$ 2.500,00). "2.500,50" e "2,500.50" viram 2500,50.
 * Devolve a menor unidade, ou null se não houver número.
 */
export function interpretarColado(texto: string, moeda: string): number | null {
  const casas = casasDecimais(moeda);
  const limpo = texto.trim().replace(/\s/g, '').replace(/[^\d.,-]/g, '');
  if (!limpo || !/\d/.test(limpo)) return null;
  const s = limpo.replace(/-/g, '');
  const virgula = s.lastIndexOf(',');
  const ponto = s.lastIndexOf('.');
  let unidades: number;
  if (virgula < 0 && ponto < 0) {
    unidades = Number(s);
  } else {
    const sep = Math.max(virgula, ponto);
    const frac = s.slice(sep + 1).replace(/\D/g, '');
    const inteiro = s.slice(0, sep).replace(/\D/g, '') || '0';
    const doisSeparadores = virgula >= 0 && ponto >= 0;
    if (!doisSeparadores && frac.length === 3 && casas !== 3) unidades = Number(inteiro + frac);
    else unidades = Number(inteiro) + Number((frac + '0'.repeat(casas)).slice(0, casas) || '0') / 10 ** casas;
  }
  if (!Number.isFinite(unidades) || unidades < 0) return null;
  return Math.round(unidades * 10 ** casas);
}

const TETO = 10 ** 12;

type Campo = HTMLElement & { definirMoeda?: (m: string) => void; definirCents?: (n: number) => void; zerar?: () => void };

/** Seletor de moeda à esquerda e o valor sempre formatado. `travada` esconde o seletor (cartão, só real). */
export function campoDinheiro(nome: string, valorCents: number, moeda: string, op?: { travada?: boolean; grande?: boolean }): HTMLElement {
  const box = document.createElement('div') as Campo;
  box.className = op?.grande ? 'fn-dinheiro fn-dinheiro-grande' : 'fn-dinheiro';
  let codigo = op?.travada ? 'BRL' : moedaValida(moeda);
  let cents = Math.max(0, Math.round(valorCents) || 0);
  let aberto = false;
  let indice = Math.max(0, MOEDAS.findIndex((m) => m.id === codigo));

  const input = document.createElement('input');
  input.name = nome;
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', nome === 'valor' ? 'Valor' : nome);

  const pintar = () => {
    input.value = formatarCentavos(cents, codigo);
    input.dataset.cents = String(cents);
    box.dataset.cents = String(cents);
    box.dataset.moeda = codigo;
  };

  const pintarBotao = (btn: HTMLButtonElement) => {
    const m = MOEDAS.find((x) => x.id === codigo) ?? MOEDAS[0]!;
    btn.innerHTML = `<img class="fn-pais" alt="" src="${BANDEIRA[m.pais]}" /><span>${m.simbolo}</span>`;
  };

  if (!op?.travada) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fn-moeda-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-label', 'Moeda');
    const lista = document.createElement('ul');
    lista.className = 'fn-moeda-lista';
    lista.hidden = true;
    lista.setAttribute('role', 'listbox');
    lista.innerHTML = MOEDAS.map((m) =>
      `<li class="mf-opcao" role="option" data-id="${m.id}"><img class="fn-pais" alt="" src="${BANDEIRA[m.pais]}" /><span>${m.nome}</span></li>`,
    ).join('');

    const marcar = () => {
      Array.from(lista.children).forEach((li, i) => li.classList.toggle('fn-moeda-ativa', i === indice));
      lista.children[indice]?.scrollIntoView({ block: 'nearest' });
    };
    let fecharMenu = () => {};
    const abrir = () => {
      if (aberto) return;
      indice = Math.max(0, MOEDAS.findIndex((m) => m.id === codigo));
      marcar();
      fecharMenu = abrirMenu(btn, lista, () => {
        aberto = false;
        btn.setAttribute('aria-expanded', 'false');
      });
      aberto = true;
      btn.setAttribute('aria-expanded', 'true');
    };
    const fechar = () => { fecharMenu(); };
    const escolher = (id: string) => {
      const proxima = moedaValida(id);
      if (proxima !== codigo) {
        const maior = cents / 10 ** casasDecimais(codigo);
        codigo = proxima;
        cents = Math.round(maior * 10 ** casasDecimais(codigo));
        pintar();
        pintarBotao(btn);
        box.dispatchEvent(new Event('change'));
      }
      fechar();
    };

    btn.addEventListener('click', () => (aberto ? fechar() : abrir()));
    btn.addEventListener('keydown', (e) => {
      if (!aberto && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (!aberto) abrir();
      const r = teclaDoMenu(e, indice, MOEDAS.length);
      if (typeof r === 'number') { indice = r; marcar(); }
      else if (r === 'escolher') escolher(MOEDAS[indice]!.id);
      else if (r === 'fechar') fechar();
    });
    lista.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (li?.dataset.id) escolher(li.dataset.id);
    });
    pintarBotao(btn);
    box.append(btn, lista);
  }

  input.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      const prox = cents * 10 + Number(e.key);
      if (prox < TETO) cents = prox;
      pintar();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      cents = Math.floor(cents / 10);
      pintar();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      cents = 0;
      pintar();
    } else if (e.key.length === 1) {
      e.preventDefault();
    }
  });
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const n = interpretarColado(e.clipboardData?.getData('text') ?? '', codigo);
    if (n != null && n < TETO) {
      cents = n;
      pintar();
    }
  });
  input.addEventListener('input', () => pintar());

  box.definirCents = (valor: number) => {
    cents = Math.max(0, Math.round(valor) || 0);
    pintar();
    box.dispatchEvent(new Event('input'));
  };
  box.definirMoeda = (m: string) => {
    if (op?.travada) return;
    const btn = box.querySelector<HTMLButtonElement>('.fn-moeda-btn');
    const proxima = moedaValida(m);
    if (proxima === codigo) return;
    const maior = cents / 10 ** casasDecimais(codigo);
    codigo = proxima;
    cents = Math.round(maior * 10 ** casasDecimais(codigo));
    pintar();
    if (btn) pintarBotao(btn);
  };
  box.zerar = () => {
    if (!op?.travada && codigo !== 'BRL') box.definirMoeda?.('BRL');
    cents = 0;
    pintar();
  };
  pintar();
  box.append(input);
  return box;
}

export function lerCampo(campo: HTMLElement): { cents: number; moeda: string } {
  const cents = Number(campo.dataset.cents ?? campo.querySelector('input')?.dataset.cents ?? '0');
  return { cents: Number.isFinite(cents) ? cents : 0, moeda: moedaValida(campo.dataset.moeda) };
}

/** Troca a moeda do campo sem perder o valor (a mesma quantia, noutra unidade de exibição). */
export function definirMoeda(campo: HTMLElement, moeda: string): void {
  (campo as Campo).definirMoeda?.(moeda);
}

export function definirCents(campo: HTMLElement, cents: number): void {
  (campo as Campo).definirCents?.(cents);
}

/** Volta o campo para zero na moeda real. */
export function zerarCampo(campo: HTMLElement): void {
  const c = campo as Campo;
  if (c.zerar) c.zerar();
  else c.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
}
