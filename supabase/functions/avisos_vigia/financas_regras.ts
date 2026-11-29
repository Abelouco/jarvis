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
  /**
   * Dia em que o saldo (ou a fatura em aberto) foi informado, AAAA-MM-DD.
   * Lançamento com occurred_on até esse dia já está dentro do valor e não entra de novo.
   */
  balance_on?: string | null;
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
  /** Primeiro vencimento (AAAA-MM-DD). Não há parcela antes desta data. */
  starts_on?: string | null;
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

const mesesEntre = (deMes: string, ateMes: string) => {
  const [a, m] = deMes.split('-').map(Number) as [number, number];
  const [b, n] = ateMes.split('-').map(Number) as [number, number];
  return b * 12 + n - (a * 12 + m);
};

/** Vencimento da conta fixa num mês ("AAAA-MM"), ou null se ela não vale nesse mês. */
export function vencimentoFixa(
  f: Pick<FixaFin, 'day_of_month' | 'active' | 'until' | 'ends_on' | 'starts_on' | 'total_installments'>,
  mes: string,
  criadaEm?: string,
): string | null {
  if (!f.active) return null;
  const [a, m] = mes.split('-').map(Number) as [number, number];
  const d = diaNoMes(a, m, f.day_of_month);
  if (f.until && d > f.until) return null;
  // ends_on é o último mês: dezembro não entra se o fim é novembro.
  if (f.ends_on && mes > f.ends_on.slice(0, 7)) return null;
  const inicio = f.starts_on?.slice(0, 10) || null;
  if (inicio) {
    if (d < inicio) return null;
    const vezes = f.total_installments && f.total_installments > 0 ? Math.round(f.total_installments) : 0;
    if (vezes) {
      const n = mesesEntre(inicio.slice(0, 7), mes);
      if (n < 0 || n >= vezes) return null;
    }
  } else if (criadaEm && mes < mesDe(criadaEm)) return null;
  return d;
}

/**
 * Vencimentos da conta fixa dentro de [de, ate]. Nada antes de starts_on,
 * no máximo N a partir do primeiro, e nada no mês seguinte a ends_on.
 */
export function ocorrencias(
  f: Pick<FixaFin, 'day_of_month' | 'active' | 'until' | 'ends_on' | 'starts_on' | 'total_installments'>,
  de: string,
  ate: string,
): string[] {
  if (!f.active || ate < de) return [];
  const ancora = f.starts_on?.slice(0, 10) || de;
  const teto = f.total_installments && f.total_installments > 0 ? Math.round(f.total_installments) : 480;
  const saida: string[] = [];
  for (let i = 0; i < teto; i++) {
    const mes = mesDe(somarMeses(`${mesDe(ancora)}-01`, i));
    if (f.ends_on && mes > f.ends_on.slice(0, 7)) break;
    const d = vencimentoFixa(f, mes);
    if (!d) continue;
    if (d > ate) break;
    if (d >= de) saida.push(d);
  }
  return saida;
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

/** Lançamento posterior ao dia do saldo informado, e até a data pedida. Sem balance_on, entra tudo até a data. */
function depoisDoCorte(conta: Pick<ContaFin, 'balance_on'>, occurred_on: string, ate?: string): boolean {
  if (ate && occurred_on > ate) return false;
  if (conta.balance_on && occurred_on <= conta.balance_on) return false;
  return true;
}

/**
 * Saldo de uma conta ou carteira em uma data. O valor digitado vale em `balance_on`:
 * só entram lançamentos pagos com balance_on < occurred_on <= ate.
 * Transferência também entra nessa janela (sai da conta de origem e entra na de destino).
 * No cartão, toda compra pesa e o pagamento da fatura entra como transferência.
 */
export function saldoConta(conta: ContaFin, lancs: LancamentoFin[], ate?: string): number {
  let s = conta.opening_balance_cents;
  for (const l of lancs) {
    if (!depoisDoCorte(conta, l.occurred_on, ate)) continue;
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

/** O mesmo que `saldoConta`. Os chamados antigos continuam por aqui. */
export function saldo(conta: ContaFin, lancs: LancamentoFin[], ate?: string): number {
  return saldoConta(conta, lancs, ate);
}

/** Soma o saldo das contas e carteiras. Cartão não entra. */
export function saldoTotal(contas: ContaFin[], lancs: LancamentoFin[], ate?: string): number {
  let t = 0;
  for (const c of contas) {
    if (c.kind === 'cartao') continue;
    t += saldoConta(c, lancs, ate);
  }
  return t;
}

/** Soma a dívida dos cartões. Conta e carteira não entram. */
export function faturaTotal(contas: ContaFin[], lancs: LancamentoFin[]): number {
  let t = 0;
  for (const c of contas) {
    if (c.kind !== 'cartao') continue;
    t += dividaCartao(c, lancs);
  }
  return t;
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
export function faturaInicialRestante(conta: Pick<ContaFin, 'id' | 'kind' | 'opening_balance_cents' | 'balance_on'>, lancs: LancamentoFin[]): number {
  if (conta.kind !== 'cartao') return 0;
  const inicial = Math.max(0, -Math.round(conta.opening_balance_cents || 0));
  let pagas = 0;
  let recebidas = 0;
  for (const l of lancs) {
    if (!depoisDoCorte(conta, l.occurred_on)) continue;
    if (l.kind === 'despesa' && l.account_id === conta.id && l.paid) pagas += l.amount_cents;
    if (l.kind === 'transferencia' && l.to_account_id === conta.id && l.paid) recebidas += l.amount_cents;
  }
  return Math.max(0, inicial - Math.max(0, recebidas - pagas));
}

/**
 * Dívida do cartão: a fatura em aberto informada em `balance_on`, mais as despesas
 * ainda não pagas depois dessa data (inclusive parcelas futuras). Receita no cartão
 * (estorno ou crédito) depois dessa data reduz a dívida. Lançamento até `balance_on`
 * já está dentro da fatura informada.
 */
export function dividaCartao(conta: Pick<ContaFin, 'id' | 'kind' | 'opening_balance_cents' | 'balance_on'>, lancs: LancamentoFin[]): number {
  if (conta.kind !== 'cartao') return 0;
  let abertas = 0;
  let creditos = 0;
  for (const l of lancs) {
    if (l.account_id !== conta.id || !depoisDoCorte(conta, l.occurred_on)) continue;
    if (l.kind === 'despesa' && !l.paid) abertas += l.amount_cents;
    if (l.kind === 'receita') creditos += l.amount_cents;
  }
  return Math.max(0, abertas + faturaInicialRestante(conta, lancs) - creditos);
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
  f: Pick<FixaFin, 'ends_on' | 'total_installments' | 'starts_on'> & { created_at?: string | null },
  hoje: string,
): { atual: number; total: number; termina: string } | null {
  const fim = f.ends_on?.slice(0, 7) || null;
  const criado = f.starts_on?.slice(0, 7) || f.created_at?.slice(0, 7) || null;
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

const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);

function comprasAbertas(
  contaId: string,
  lancs: Pick<LancamentoFin, 'kind' | 'account_id' | 'paid' | 'occurred_on' | 'amount_cents'>[],
  de: string,
  ate: string,
): number {
  let s = 0;
  for (const l of lancs) {
    if (l.kind === 'despesa' && l.account_id === contaId && !l.paid && l.occurred_on >= de && l.occurred_on < ate) {
      s += l.amount_cents;
    }
  }
  return s;
}

export interface StatusCartao {
  fatura_cents: number;
  /** AAAA-MM-DD do vencimento que a tela deve mostrar. */
  vence_em: string;
  /** Dias até o vencimento. Negativo quando já venceu. */
  dias: number;
  /** null quando o cartão não tem limite. */
  uso_pct: number | null;
  situacao: 'ok' | 'hoje' | 'vencida';
}

/**
 * Situação da fatura que importa agora: a atrasada ainda aberta, ou a próxima que ainda não venceu.
 * O percentual usa a dívida inteira do cartão (fatura informada + compras em aberto).
 */
export function statusCartao(
  conta: Pick<ContaFin, 'id' | 'kind' | 'closing_day' | 'due_day' | 'opening_balance_cents' | 'credit_limit_cents'>,
  lancamentos: LancamentoFin[],
  hoje: string,
): StatusCartao {
  const meses = [0, 1, 2, 3].map((i) => mesDe(somarMeses(hoje, i - 1)));
  const ciclos = meses.map((mes) => {
    const p = periodoDaFatura(conta, mes);
    return { ...p, mes, aberta: comprasAbertas(conta.id, lancamentos, p.de, p.ate) };
  });
  const atrasado = ciclos.find((c) => c.vencimento < hoje && c.aberta > 0);
  const futuro = ciclos.find((c) => c.vencimento >= hoje);
  const escolhido = atrasado ?? futuro ?? ciclos[ciclos.length - 1]!;
  let fatura = escolhido.aberta;
  if (escolhido.mes === faturaDaCompra(conta, hoje).mes) fatura += faturaInicialRestante(conta, lancamentos);
  const dias = diasEntre(hoje, escolhido.vencimento);
  const uso = usoCartao(dividaCartao(conta, lancamentos), conta.credit_limit_cents);
  return {
    fatura_cents: fatura,
    vence_em: escolhido.vencimento,
    dias,
    uso_pct: uso ? uso.pct : null,
    situacao: dias < 0 ? 'vencida' : dias === 0 ? 'hoje' : 'ok',
  };
}

export interface ProximoVencimento {
  tipo: 'lancamento' | 'fixa' | 'fatura';
  id: string;
  ids: string[];
  descricao: string;
  valor: number;
  vence: string;
  kind: 'despesa' | 'receita';
  atrasada: boolean;
}

/**
 * Uma linha por conta fixa (a atrasada mais antiga, ou a próxima), uma fatura por cartão
 * e cada lançamento a pagar uma vez. Fixa já encerrada não entra.
 */
export function proximosVencimentos(
  fixas: (FixaFin & { created_at?: string | null })[],
  cartoes: Pick<ContaFin, 'id' | 'name' | 'kind' | 'closing_day' | 'due_day' | 'opening_balance_cents' | 'credit_limit_cents'>[],
  lancamentos: LancamentoFin[],
  hoje: string,
): ProximoVencimento[] {
  const itens: ProximoVencimento[] = [];
  const idsCartao = new Set(cartoes.filter((c) => c.kind === 'cartao').map((c) => c.id));

  for (const f of fixas) {
    if (!f.active) continue;
    if (f.ends_on && mesDe(f.ends_on) < mesDe(hoje)) continue;
    const inicio = f.created_at ? mesDe(f.created_at) : mesDe(somarMeses(hoje, -1));
    const atrasadas: string[] = [];
    let futura: string | null = null;
    for (let i = 0; i < 36; i++) {
      const mes = mesDe(somarMeses(`${inicio}-01`, i));
      if (mes > mesDe(somarMeses(hoje, 14))) break;
      const vence = vencimentoFixa(f, mes, f.created_at ?? undefined);
      if (!vence) continue;
      const lancada = lancamentos.some((l) => l.recurring_id === f.id && mesDe(l.occurred_on) === mes);
      if (lancada) continue;
      if (vence < hoje) atrasadas.push(vence);
      else if (!futura) futura = vence;
    }
    const vence = atrasadas[0] ?? futura;
    if (!vence) continue;
    itens.push({
      tipo: 'fixa', id: f.id, ids: [f.id], descricao: f.description,
      valor: f.amount_cents, vence, kind: f.kind, atrasada: vence < hoje,
    });
  }

  for (const c of cartoes) {
    if (c.kind !== 'cartao') continue;
    const st = statusCartao(c, lancamentos, hoje);
    if (st.fatura_cents <= 0) continue;
    const periodo = periodoDaFatura(c, st.vence_em.slice(0, 7));
    const ids = lancamentos
      .filter((l) => l.account_id === c.id && l.kind === 'despesa' && !l.paid && l.occurred_on >= periodo.de && l.occurred_on < periodo.ate)
      .map((l) => l.id);
    itens.push({
      tipo: 'fatura', id: c.id, ids, descricao: `Fatura ${c.name}`,
      valor: st.fatura_cents, vence: st.vence_em, kind: 'despesa', atrasada: st.situacao === 'vencida',
    });
  }

  for (const l of lancamentos) {
    if (l.paid || l.kind === 'transferencia') continue;
    if (l.account_id && idsCartao.has(l.account_id)) continue;
    const vence = l.due_on ?? l.occurred_on;
    itens.push({
      tipo: 'lancamento', id: l.id, ids: [l.id], descricao: l.description,
      valor: l.amount_cents, vence, kind: l.kind, atrasada: vence < hoje,
    });
  }

  return itens.sort((a, b) => Number(b.atrasada) - Number(a.atrasada) || a.vence.localeCompare(b.vence) || a.descricao.localeCompare(b.descricao, 'pt-BR'));
}

/**
 * "mercado" → "Mercado", "ifood" → "Ifood", "PIX" fica "PIX".
 * null quando não tem 2 a 30 letras (acento, espaço e hífen entram).
 */
export function normalizarCategoria(txt: string): string | null {
  const limpo = txt.trim().replace(/\s+/g, ' ');
  if (limpo.length < 2 || limpo.length > 30) return null;
  if (!/^[\p{L}]+(?:[ -][\p{L}]+)*$/u.test(limpo)) return null;
  const palavras = limpo.split(' ').map((palavra) => palavra.split('-').map((pedaco) => {
    const maiuscula = pedaco.toLocaleUpperCase('pt-BR');
    const minuscula = pedaco.toLocaleLowerCase('pt-BR');
    if (pedaco.length >= 2 && pedaco === maiuscula && pedaco !== minuscula) return pedaco;
    return minuscula;
  }).join('-'));
  let s = palavras.join(' ');
  const primeira = s.charAt(0);
  const alta = primeira.toLocaleUpperCase('pt-BR');
  if (primeira !== alta) s = alta + s.slice(1);
  return s;
}

const tetoParcelas = (n: number) => Math.max(1, Math.min(Math.floor(n) || 1, 48));

/** Valor de cada parcela igual. O resto dos centavos fica na primeira, como em parcelar. */
export function cadaParcela(totalCentavos: number, n: number): number {
  return Math.floor(Math.max(0, Math.round(totalCentavos)) / tetoParcelas(n));
}

/** Total quando o dono muda o valor de cada parcela: parcela × N. */
export function totalDasParcelas(cadaCentavos: number, n: number): number {
  return Math.max(0, Math.round(cadaCentavos)) * tetoParcelas(n);
}

const MES_FRASE = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function reaisFrase(c: number): string {
  const t = reais(c);
  return t.endsWith(',00') ? t.slice(0, -3) : t;
}

/** Uma frase pronta do mês, sem IA. */
export function fraseDoMes(despesasCents: number, anteriorCents: number, mes: string, maiorCategoria: string | null): string {
  const i = Number(mes.slice(5, 7)) - 1;
  const nome = MES_FRASE[i] ?? mes;
  const ant = MES_FRASE[(i + 11) % 12] ?? '';
  let s = `Você gastou ${reaisFrase(despesasCents)} em ${nome}`;
  const c = comparativo(despesasCents, anteriorCents);
  if (c.pct != null && c.pct !== 0) s += `, ${Math.abs(c.pct)}% a ${c.pct < 0 ? 'menos' : 'mais'} que ${ant}`;
  s += maiorCategoria ? `. Maior gasto: ${maiorCategoria}.` : '.';
  return s;
}

/** Mensagem de salvamento para o dono. O detalhe técnico fica no console. */
export function erroHumano(e: unknown): string {
  const msg = e instanceof Error
    ? e.message
    : (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? ''));
  const code = e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '';
  console.error(e);
  if (code === '23505' || /duplicate key|unique constraint|fin_accounts_nome_idx/i.test(msg)) {
    return 'Você já tem uma conta com esse nome.';
  }
  if (/failed to fetch|networkerror|network request failed|load failed|sem conex[aã]o|offline|fetch failed/i.test(msg)) {
    return 'Sem conexão. Tente de novo.';
  }
  return 'Não consegui salvar. Tente de novo.';
}
