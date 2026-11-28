// Cópia de packages/core/src/financas.ts para o vigia (aviso conta_vencer). Não edite aqui: edite lá e copie.
// O teste decisao.test.ts confere que as duas são iguais (menos estas 2 linhas).
// Dinheiro sempre em centavos inteiros; datas AAAA-MM-DD no fuso de São Paulo.

export interface ContaFin {
  id: string;
  name: string;
  kind: 'conta' | 'cartao' | 'carteira';
  opening_balance_cents: number;
  closing_day: number | null;
  due_day: number | null;
  /** Teto do cartão, em centavos. Ausente ou null = sem limite. */
  credit_limit_cents?: number | null;
  /** Cor do cartão na tela, no formato #RRGGBB. */
  color?: string | null;
  /** Moeda da conta. Ausente = real. Sem conversão de câmbio. */
  currency?: string | null;
  /** Bandeira do cartão (visa, mastercard, …). */
  brand?: string | null;
  /** Id da lista de bancos, ou nulo para carteira e cartão. */
  bank_id?: string | null;
}

export interface LancamentoFin {
  id: string;
  kind: 'despesa' | 'receita' | 'transferencia';
  amount_cents: number;
  account_id: string | null;
  to_account_id: string | null;
  occurred_on: string;
  paid: boolean;
  due_on: string | null;
  category: string | null;
  description: string;
  recurring_id: string | null;
  /** Moeda do lançamento. Ausente = real. */
  currency?: string | null;
}

export interface FixaFin {
  id: string;
  description: string;
  kind: 'despesa' | 'receita';
  amount_cents: number;
  day_of_month: number;
  active: boolean;
  until: string | null;
  account_id: string | null;
  category: string | null;
  /** Último mês em que a fixa vale (AAAA-MM-DD). No mês seguinte ela sai. */
  ends_on?: string | null;
  /** Quantas vezes, quando a fixa tem fim. */
  total_installments?: number | null;
  currency?: string | null;
}

/** "R$ 1.234,56" / "45,90" / "45.9" / "1.200" / 30 -> centavos. null = não é valor. */
export function centavos(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null;
  if (typeof v !== 'string') return null;
  let s = v.trim().toLowerCase().replace(/r\$|reais?|\s/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const virgula = s.lastIndexOf(',');
  const ponto = s.lastIndexOf('.');
  if (virgula > ponto) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (ponto > -1 && s.length - ponto - 1 === 3 && virgula === -1) s = s.replace(/\./g, ''); // 1.200 (milhar)
  else s = s.replace(/,/g, ''); // 1,234.56 ou 45.9
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** 123456 -> "R$ 1.234,56" (negativo com sinal). */
export function reais(c: number): string {
  const neg = c < 0;
  const abs = Math.abs(Math.round(c));
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}R$ ${inteiro},${String(abs % 100).padStart(2, '0')}`;
}

const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const doisDig = (n: number) => String(n).padStart(2, '0');

/** Dia do mês, sem passar do último dia ("dia 31" em fevereiro = 28/29). mes = 1..12. */
export function diaNoMes(ano: number, mes: number, dia: number): string {
  return `${ano}-${doisDig(mes)}-${doisDig(Math.min(dia, ultimoDia(ano, mes)))}`;
}

/** Soma meses a uma data, mantendo o dia (ou o último dia do mês). */
export function somarMeses(data: string, n: number, dia?: number): string {
  const [a, m, d] = data.split('-').map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + n;
  return diaNoMes(Math.floor(total / 12), (total % 12) + 1, dia ?? d);
}

export const mesDe = (data: string) => data.slice(0, 7);

/** Vencimento da conta fixa num mês ("AAAA-MM"), ou null se ela não vale nesse mês. */
export function vencimentoFixa(f: Pick<FixaFin, 'day_of_month' | 'active' | 'until' | 'ends_on'>, mes: string, criadaEm?: string): string | null {
  if (!f.active) return null;
  const [a, m] = mes.split('-').map(Number) as [number, number];
  const d = diaNoMes(a, m, f.day_of_month);
  if (f.until && d > f.until) return null;
  // ends_on é o último mês: dezembro não entra se o fim é novembro.
  if (f.ends_on && mes > f.ends_on.slice(0, 7)) return null;
  if (criadaEm && mes < mesDe(criadaEm)) return null;
  return d;
}

/**
 * Fatura do cartão onde cai uma compra. Compra no dia do fechamento ou depois vai para a próxima.
 * Devolve o fechamento, o vencimento e a "fatura de" (mês do vencimento).
 */
export function faturaDaCompra(cartao: Pick<ContaFin, 'closing_day' | 'due_day'>, data: string) {
  const fecha = cartao.closing_day ?? 1;
  const vence = cartao.due_day ?? fecha;
  const [a, m, d] = data.split('-').map(Number) as [number, number, number];
  let fechamento = diaNoMes(a, m, fecha);
  if (d >= Math.min(fecha, ultimoDia(a, m))) fechamento = somarMeses(`${a}-${doisDig(m)}-01`, 1, fecha);
  // Vencimento depois do fechamento: no mesmo mês se o dia vem depois; senão, no mês seguinte.
  const vencimento = vence > fecha ? somarMeses(fechamento, 0, vence) : somarMeses(fechamento, 1, vence);
  return { fechamento, vencimento, mes: mesDe(vencimento) };
}

/** Período de compras de uma fatura (a que vence no mês "AAAA-MM"): [de, ate). */
export function periodoDaFatura(cartao: Pick<ContaFin, 'closing_day' | 'due_day'>, mesVencimento: string) {
  const fecha = cartao.closing_day ?? 1;
  const vence = cartao.due_day ?? fecha;
  const vencimento = somarMeses(`${mesVencimento}-01`, 0, vence);
  const fechamento = vence > fecha ? somarMeses(vencimento, 0, fecha) : somarMeses(vencimento, -1, fecha);
  return { de: somarMeses(fechamento, -1, fecha), ate: fechamento, vencimento };
}

/** Parcelas: o resto dos centavos vai na primeira; uma por mês a partir da data. */
export function parcelar(totalCentavos: number, n: number, primeira: string): { no: number; valor: number; data: string }[] {
  const q = Math.max(1, Math.min(Math.floor(n), 72));
  const base = Math.floor(totalCentavos / q);
  const resto = totalCentavos - base * q;
  const dia = Number(primeira.slice(8, 10));
  return Array.from({ length: q }, (_, i) => ({ no: i + 1, valor: base + (i === 0 ? resto : 0), data: somarMeses(primeira, i, dia) }));
}

/**
 * Saldo de uma conta. Na conta e na carteira só conta o que foi pago; no cartão toda compra pesa
 * (o saldo negativo é o que se deve) e o pagamento da fatura entra como transferência.
 */
export function saldo(conta: ContaFin, lancs: LancamentoFin[], ate?: string): number {
  let s = conta.opening_balance_cents;
  for (const l of lancs) {
    if (ate && l.occurred_on > ate) continue;
    const vale = l.paid || conta.kind === 'cartao';
    if (l.kind === 'transferencia') {
      if (l.account_id === conta.id && vale) s -= l.amount_cents;
      if (l.to_account_id === conta.id && vale) s += l.amount_cents;
    } else if (l.account_id === conta.id && vale) {
      s += l.kind === 'receita' ? l.amount_cents : -l.amount_cents;
    }
  }
  return s;
}

/** Resumo de um mês: receitas, despesas (sem transferências), por categoria (maior primeiro). */
export function resumoMes(lancs: LancamentoFin[], mes: string) {
  let receitas = 0;
  let despesas = 0;
  const porCategoria = new Map<string, number>();
  for (const l of lancs) {
    if (mesDe(l.occurred_on) !== mes || l.kind === 'transferencia') continue;
    if (l.kind === 'receita') receitas += l.amount_cents;
    else {
      despesas += l.amount_cents;
      const c = l.category?.trim() || 'Outros';
      porCategoria.set(c, (porCategoria.get(c) ?? 0) + l.amount_cents);
    }
  }
  return {
    receitas, despesas, saldo: receitas - despesas,
    categorias: [...porCategoria.entries()].sort((a, b) => b[1] - a[1]).map(([categoria, total]) => ({ categoria, total })),
  };
}

/**
 * O que vence num período: lançamentos não pagos com vencimento e contas fixas do mês ainda sem
 * lançamento. Ordenado pela data.
 */
export function aVencer(lancs: LancamentoFin[], fixas: FixaFin[], de: string, ate: string) {
  const itens: { tipo: 'lancamento' | 'fixa'; id: string; descricao: string; valor: number; vence: string; kind: 'despesa' | 'receita' }[] = [];
  for (const l of lancs) {
    const vence = l.due_on ?? (l.paid ? null : l.occurred_on);
    if (l.paid || !vence || vence < de || vence > ate || l.kind === 'transferencia') continue;
    itens.push({ tipo: 'lancamento', id: l.id, descricao: l.description, valor: l.amount_cents, vence, kind: l.kind });
  }
  const meses = new Set([mesDe(de), mesDe(ate)]);
  for (const f of fixas) {
    for (const mes of meses) {
      const vence = vencimentoFixa(f, mes);
      if (!vence || vence < de || vence > ate) continue;
      const lancada = lancs.some((l) => l.recurring_id === f.id && mesDe(l.occurred_on) === mes);
      if (!lancada) itens.push({ tipo: 'fixa', id: f.id, descricao: f.description, valor: f.amount_cents, vence, kind: f.kind });
    }
  }
  return itens.sort((a, b) => a.vence.localeCompare(b.vence));
}

/** Despesas do mês por categoria, da maior para a menor. Sem categoria vira "Outros"; acima de 6, o resto também. */
export function porCategoria(lancamentos: LancamentoFin[], mes: string): { categoria: string; cents: number; pct: number }[] {
  const mapa = new Map<string, number>();
  for (const l of lancamentos) {
    if (l.kind !== 'despesa' || mesDe(l.occurred_on) !== mes) continue;
    const c = l.category?.trim() || 'Outros';
    mapa.set(c, (mapa.get(c) ?? 0) + l.amount_cents);
  }
  const ordenadas = [...mapa.entries()]
    .map(([categoria, cents]) => ({ categoria, cents }))
    .sort((a, b) => b.cents - a.cents || a.categoria.localeCompare(b.categoria, 'pt-BR'));
  let itens = ordenadas;
  if (ordenadas.length > 6) {
    const cauda = ordenadas.slice(5);
    const cabeca = ordenadas.slice(0, 5).filter((i) => i.categoria !== 'Outros');
    const ja = ordenadas.slice(0, 5).find((i) => i.categoria === 'Outros')?.cents ?? 0;
    const cents = ja + cauda.reduce((s, i) => s + i.cents, 0);
    itens = [...cabeca, { categoria: 'Outros', cents }]
      .sort((a, b) => b.cents - a.cents || a.categoria.localeCompare(b.categoria, 'pt-BR'));
  }
  const total = itens.reduce((s, i) => s + i.cents, 0);
  return itens.map((i) => ({ ...i, pct: total > 0 ? Math.round((i.cents * 100) / total) : 0 }));
}

/** Os n meses até mesFinal ("AAAA-MM"), do mais antigo ao mais novo. Mês sem lançamento entra com zero. */
export function serieMeses(lancamentos: LancamentoFin[], mesFinal: string, n = 6): { mes: string; receitas: number; despesas: number }[] {
  const q = Math.max(1, Math.floor(n));
  const saida: { mes: string; receitas: number; despesas: number }[] = [];
  for (let i = q - 1; i >= 0; i--) {
    const mes = mesDe(somarMeses(`${mesFinal}-01`, -i));
    const r = resumoMes(lancamentos, mes);
    saida.push({ mes, receitas: r.receitas, despesas: r.despesas });
  }
  return saida;
}

/** Diferença do mês atual para o anterior. Se o anterior for 0, pct fica null. */
export function comparativo(atual: number, anterior: number): { delta_cents: number; pct: number | null } {
  const delta_cents = atual - anterior;
  if (anterior === 0) return { delta_cents, pct: null };
  return { delta_cents, pct: Math.round((delta_cents / anterior) * 100) };
}

/**
 * Quanto da dívida cabe no limite. A dívida vem de `dividaCartao` (fatura em aberto
 * mais o que ainda não foi pago, de qualquer ciclo). Sem limite (null ou 0), devolve null.
 * O disponível é o limite menos a dívida, e nunca passa do limite.
 */
export function usoCartao(divida_cents: number, limite_cents: number | null | undefined): { pct: number; disponivel_cents: number } | null {
  if (limite_cents == null || limite_cents <= 0) return null;
  const divida = Math.max(0, Math.round(divida_cents));
  return { pct: Math.round((divida / limite_cents) * 100), disponivel_cents: Math.min(limite_cents, limite_cents - divida) };
}

/**
 * O que ainda resta da fatura em aberto informada na criação do cartão.
 * Ela fica em `opening_balance_cents` negativo. Um pagamento (transferência para o cartão)
 * abate essa fatura só depois de cobrir as despesas que já foram marcadas como pagas,
 * para não descontar duas vezes a mesma compra.
 */
export function faturaInicialRestante(conta: Pick<ContaFin, 'id' | 'kind' | 'opening_balance_cents'>, lancs: LancamentoFin[]): number {
  if (conta.kind !== 'cartao') return 0;
  const inicial = Math.max(0, -Math.round(conta.opening_balance_cents || 0));
  let pagas = 0;
  let recebidas = 0;
  for (const l of lancs) {
    if (l.kind === 'despesa' && l.account_id === conta.id && l.paid) pagas += l.amount_cents;
    if (l.kind === 'transferencia' && l.to_account_id === conta.id && l.paid) recebidas += l.amount_cents;
  }
  return Math.max(0, inicial - Math.max(0, recebidas - pagas));
}

/**
 * Dívida do cartão: a fatura em aberto informada na criação mais todas as despesas
 * ainda não pagas, de qualquer ciclo, inclusive as parcelas futuras já lançadas.
 */
export function dividaCartao(conta: Pick<ContaFin, 'id' | 'kind' | 'opening_balance_cents'>, lancs: LancamentoFin[]): number {
  if (conta.kind !== 'cartao') return 0;
  let abertas = 0;
  for (const l of lancs) {
    if (l.kind === 'despesa' && l.account_id === conta.id && !l.paid) abertas += l.amount_cents;
  }
  return abertas + faturaInicialRestante(conta, lancs);
}

const diferencaMeses = (de: string, ate: string) => {
  const [a, m] = de.slice(0, 7).split('-').map(Number) as [number, number];
  const [b, n] = ate.slice(0, 7).split('-').map(Number) as [number, number];
  return b * 12 + n - (a * 12 + m);
};

/**
 * Andamento de uma conta fixa com fim. `atual` é o mês corrente dentro da série
 * (1 no mês em que ela começa). Sem fim, devolve null.
 */
export function progressoFixa(
  f: Pick<FixaFin, 'ends_on' | 'total_installments'> & { created_at?: string | null },
  hoje: string,
): { atual: number; total: number; termina: string } | null {
  const fim = f.ends_on?.slice(0, 7) || null;
  const criado = f.created_at?.slice(0, 7) || null;
  let total = f.total_installments && f.total_installments > 0 ? Math.round(f.total_installments) : null;
  let inicio = criado;
  if (!inicio && fim && total) inicio = mesDe(somarMeses(`${fim}-01`, -(total - 1)));
  if (inicio && fim && !total) total = diferencaMeses(inicio, fim) + 1;
  if (inicio && total && !fim) {
    const calculado = mesDe(somarMeses(`${inicio}-01`, total - 1));
    return montarProgresso(inicio, calculado, total, hoje);
  }
  if (!inicio || !fim || !total || total < 1) return null;
  return montarProgresso(inicio, fim, total, hoje);
}

function montarProgresso(inicio: string, fim: string, total: number, hoje: string): { atual: number; total: number; termina: string } {
  let atual = diferencaMeses(inicio, hoje.slice(0, 7)) + 1;
  if (atual < 1) atual = 1;
  if (atual > total) atual = total;
  return { atual, total, termina: fim };
}

/**
 * Compras parceladas ainda em curso. parcela_atual = a última com data <= hoje
 * (ou a primeira, se nenhuma chegou). restante = a soma das parcelas seguintes.
 * Some quando a última parcela já passou.
 */
export function parcelasAtivas(
  lancamentos: {
    description: string; amount_cents: number; occurred_on: string;
    installment_group?: string | null; installment_no?: number | null; installment_total?: number | null;
  }[],
  hoje: string,
): { descricao: string; parcela_atual: number; total_parcelas: number; valor_parcela_cents: number; restante_cents: number }[] {
  const grupos = new Map<string, typeof lancamentos>();
  for (const l of lancamentos) {
    if (!l.installment_group || (l.installment_total ?? 0) < 2) continue;
    const arr = grupos.get(l.installment_group) ?? [];
    arr.push(l);
    grupos.set(l.installment_group, arr);
  }
  const saida: { descricao: string; parcela_atual: number; total_parcelas: number; valor_parcela_cents: number; restante_cents: number; quando: string }[] = [];
  for (const itens of grupos.values()) {
    itens.sort((a, b) => (a.installment_no ?? 0) - (b.installment_no ?? 0) || a.occurred_on.localeCompare(b.occurred_on));
    const total = itens.reduce((m, i) => Math.max(m, i.installment_total ?? 0), 0);
    const ultimoNo = itens.reduce((m, i) => Math.max(m, i.installment_no ?? 0), 0);
    const ultimaData = itens.reduce((m, i) => (i.occurred_on > m ? i.occurred_on : m), '');
    if (ultimaData < hoje && ultimoNo >= total) continue;
    const passadas = itens.filter((i) => i.occurred_on <= hoje);
    const atual = passadas.length ? passadas[passadas.length - 1] : itens[0];
    if (!atual) continue;
    const no = atual.installment_no ?? 1;
    const restante = itens.filter((i) => (i.installment_no ?? 0) > no).reduce((s, i) => s + i.amount_cents, 0);
    saida.push({
      descricao: atual.description, parcela_atual: no, total_parcelas: total,
      valor_parcela_cents: atual.amount_cents, restante_cents: restante, quando: atual.occurred_on,
    });
  }
  return saida
    .sort((a, b) => a.quando.localeCompare(b.quando) || a.descricao.localeCompare(b.descricao, 'pt-BR'))
    .map((r) => ({
      descricao: r.descricao, parcela_atual: r.parcela_atual, total_parcelas: r.total_parcelas,
      valor_parcela_cents: r.valor_parcela_cents, restante_cents: r.restante_cents,
    }));
}
