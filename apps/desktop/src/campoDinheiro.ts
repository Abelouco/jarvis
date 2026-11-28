// Campo de dinheiro: seletor de moeda e digitação da direita para a esquerda, como máquina de cartão.
// O valor real fica em data-cents (a menor unidade: centavos no real, ienes no iene). Sem câmbio.

export interface Moeda {
  id: string;
  bandeira: string;
  simbolo: string;
  nome: string;
}

export const MOEDAS: Moeda[] = [
  { id: 'BRL', bandeira: '🇧🇷', simbolo: 'R$', nome: 'real' },
  { id: 'USD', bandeira: '🇺🇸', simbolo: 'US$', nome: 'dólar' },
  { id: 'EUR', bandeira: '🇪🇺', simbolo: '€', nome: 'euro' },
  { id: 'GBP', bandeira: '🇬🇧', simbolo: '£', nome: 'libra' },
  { id: 'JPY', bandeira: '🇯🇵', simbolo: '¥', nome: 'iene' },
  { id: 'CAD', bandeira: '🇨🇦', simbolo: 'C$', nome: 'dólar canadense' },
  { id: 'AUD', bandeira: '🇦🇺', simbolo: 'A$', nome: 'dólar australiano' },
  { id: 'CHF', bandeira: '🇨🇭', simbolo: 'CHF', nome: 'franco' },
  { id: 'ARS', bandeira: '🇦🇷', simbolo: 'AR$', nome: 'peso' },
  { id: 'CNY', bandeira: '🇨🇳', simbolo: 'CN¥', nome: 'yuan' },
];

const IDS = new Set(MOEDAS.map((m) => m.id));

export function moedaValida(id: string | null | undefined): string {
  const s = (id ?? '').trim().toUpperCase();
  return IDS.has(s) ? s : 'BRL';
}

export function nomeMoeda(id: string): string {
  return MOEDAS.find((m) => m.id === moedaValida(id))?.nome ?? 'real';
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

/** Seletor de moeda à esquerda e o valor sempre formatado. O número real fica em data-cents. */
export function campoDinheiro(nome: string, valorCents: number, moeda: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'fn-dinheiro';
  let codigo = moedaValida(moeda);
  let cents = Math.max(0, Math.round(valorCents) || 0);

  const sel = document.createElement('select');
  sel.setAttribute('aria-label', 'Moeda');
  sel.innerHTML = MOEDAS.map((m) => `<option value="${m.id}">${m.bandeira} ${m.id} ${m.simbolo}</option>`).join('');
  sel.value = codigo;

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
    sel.value = codigo;
  };
  pintar();

  sel.addEventListener('change', () => {
    const proxima = moedaValida(sel.value);
    if (proxima === codigo) return;
    const maior = cents / 10 ** casasDecimais(codigo);
    codigo = proxima;
    cents = Math.round(maior * 10 ** casasDecimais(codigo));
    pintar();
  });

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

  // O valor exibido é só a máscara. Se o navegador mudar o texto, volta para o formatado.
  input.addEventListener('input', () => pintar());

  box.append(sel, input);
  return box;
}

export function lerCampo(campo: HTMLElement): { cents: number; moeda: string } {
  const cents = Number(campo.dataset.cents ?? campo.querySelector('input')?.dataset.cents ?? '0');
  return { cents: Number.isFinite(cents) ? cents : 0, moeda: moedaValida(campo.dataset.moeda) };
}

/** Troca a moeda do campo sem perder o valor (a mesma quantia, noutra unidade de exibição). */
export function definirMoeda(campo: HTMLElement, moeda: string): void {
  const sel = campo.querySelector('select');
  if (!sel) return;
  sel.value = moedaValida(moeda);
  sel.dispatchEvent(new Event('change'));
}

/** Volta o campo para zero na moeda real. */
export function zerarCampo(campo: HTMLElement): void {
  const sel = campo.querySelector('select');
  if (sel && sel.value !== 'BRL') {
    sel.value = 'BRL';
    sel.dispatchEvent(new Event('change'));
  }
  campo.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
}
