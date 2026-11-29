// Gráficos do painel de finanças. SVG feito à mão: sem biblioteca. Cada função devolve a string do desenho.

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Centavos -> "R$ 1.234,56". */
export function moeda(centavos: number): string {
  const n = Number(centavos);
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number.isFinite(n) ? n : 0) / 100);
}

const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Rosca de 180 px. A cor de cada fatia é a classe fn-c1..fn-c7; o total fica no centro. */
export function rosca(fatias: { valor: number }[], total: number): string {
  const cx = 90;
  const cy = 90;
  const r = 64;
  const esp = 16;
  const circ = 2 * Math.PI * r;
  const partes = fatias.filter((f) => f.valor > 0);
  const soma = partes.reduce((s, f) => s + f.valor, 0) || total;
  let ang = 0;
  const arcos = partes.map((f, i) => {
    const len = soma > 0 ? (f.valor / soma) * circ : 0;
    const dash = `${len.toFixed(3)} ${(circ - len).toFixed(3)}`;
    const off = (-ang).toFixed(3);
    ang += len;
    return `<circle data-fatia="${i}" class="fn-arco fn-c${(i % 7) + 1}" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="${esp}" stroke-dasharray="${dash}" stroke-dashoffset="${off}"/>`;
  }).join('');
  const vazio = partes.length
    ? ''
    : `<circle class="fn-arco-vazio" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="${esp}"/>`;
  return `<svg class="fn-rosca-svg" viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="Onde foi o dinheiro">
    <g transform="rotate(-90 ${cx} ${cy})">${vazio}${arcos}</g>
    <text class="fn-rosca-total fn-moeda" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central">${xml(moeda(total))}</text>
  </svg>`;
}

/** Barras de receita e despesa, lado a lado, com o mês selecionado marcado. */
export function barras(serie: { mes: string; receitas: number; despesas: number }[], mesSelecionado?: string): string {
  const w = 360;
  const h = 168;
  const padL = 8;
  const padR = 8;
  const padT = 12;
  const padB = 22;
  const n = Math.max(serie.length, 1);
  const max = Math.max(1, ...serie.flatMap((s) => [s.receitas, s.despesas]));
  const grupo = (w - padL - padR) / n;
  const base = h - padB;
  const area = base - padT;
  const grades = [0.25, 0.5, 0.75, 1].map((g) => {
    const y = (base - area * g).toFixed(1);
    return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" class="fn-grade-linha"/>`;
  }).join('');
  const cols = serie.map((s, i) => {
    const cx = padL + i * grupo + grupo / 2;
    const bw = Math.min(10, grupo * 0.28);
    const gap = 3;
    const hR = (s.receitas / max) * area;
    const hD = (s.despesas / max) * area;
    const sel = s.mes === mesSelecionado;
    const rot = MES[Number(s.mes.slice(5, 7)) - 1] ?? s.mes;
    const fundo = sel
      ? `<rect class="fn-barra-fundo" x="${(padL + i * grupo + 2).toFixed(1)}" y="${padT}" width="${(grupo - 4).toFixed(1)}" height="${area.toFixed(1)}" rx="6"/>`
      : '';
    return `<g${sel ? ' data-sel="1"' : ''}>${fundo}
      <rect class="fn-barra fn-barra-rec" x="${(cx - bw - gap / 2).toFixed(1)}" y="${(base - hR).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(hR, 0).toFixed(1)}" rx="2"><title>${xml(`Receitas ${moeda(s.receitas)}`)}</title></rect>
      <rect class="fn-barra fn-barra-desp" x="${(cx + gap / 2).toFixed(1)}" y="${(base - hD).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(hD, 0).toFixed(1)}" rx="2"><title>${xml(`Despesas ${moeda(s.despesas)}`)}</title></rect>
      <text class="fn-barra-mes" x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="middle">${rot}</text>
    </g>`;
  }).join('');
  return `<svg class="fn-barras-svg" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="Últimos 6 meses">${grades}${cols}</svg>`;
}

/** Barra gasto/orçamento. Âmbar a partir de 80% e vermelho a partir de 100%. A cor é a classe. */
export function barraOrcamento(gasto: number, teto: number): string {
  if (teto <= 0) return '';
  const pct = Math.round((Math.max(0, gasto) / teto) * 100);
  const cls = pct >= 100 ? 'fn-orc-estouro' : pct >= 80 ? 'fn-orc-apertado' : 'fn-orc-ok';
  return `<span class="fn-orc ${cls}" title="${pct}%"><i style="width:${Math.min(pct, 100)}%"></i></span>`;
}

/** Linha de 80×24, sem eixos. A cor vem do currentColor. */
export function sparkline(valores: number[]): string {
  const w = 80;
  const h = 24;
  const p = 2;
  const nums = valores.length ? valores : [0];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min;
  const pts = nums.map((v, i) => {
    const x = nums.length === 1 ? w / 2 : p + (i * (w - p * 2)) / (nums.length - 1);
    const y = span === 0 ? h / 2 : p + (h - p * 2) * (1 - (v - min) / span);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `<svg class="fn-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
