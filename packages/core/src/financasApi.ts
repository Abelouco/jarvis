// Finanças no app (Fase 4 · etapa 6): lê e escreve direto no Supabase (como os avisos; nada no banco local).
// Toda escrita grava recibo em `undo_receipts`, então "desfaz" na conversa também alcança o que foi feito pela tela.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  aVencer, faturaDaCompra, mesDe, parcelar, resumoMes, saldoConta, somarMeses,
  type ContaFin, type FixaFin, type LancamentoFin,
} from './financas';
import { novoId } from './local';

export type Lancamento = LancamentoFin & {
  installment_group: string | null;
  installment_no: number | null;
  installment_total: number | null;
};
export type Fixa = FixaFin & { created_at: string };

const CAMPOS_L = 'id, kind, amount_cents, account_id, to_account_id, occurred_on, paid, due_on, category, description, recurring_id, installment_group, installment_no, installment_total, currency';
const CAMPOS_C = 'id, name, kind, opening_balance_cents, closing_day, due_day, credit_limit_cents, color, currency, brand, bank_id, balance_on';
const CAMPOS_C_SEM_DATA = CAMPOS_C.replace(', balance_on', '');
const colunaNova = (msg: string) => /balance_on|schema cache|Could not find/i.test(msg);
const CAMPOS_F = 'id, description, kind, amount_cents, day_of_month, active, until, account_id, category, created_at, ends_on, total_installments, currency, starts_on';

export interface NovoLancamento {
  kind: 'despesa' | 'receita';
  amount_cents: number;
  description: string;
  category?: string | null;
  account_id?: string | null;
  occurred_on: string;
  /** false = a pagar (boleto, conta que ainda vence). */
  paid?: boolean;
  parcelas?: number;
  currency?: string | null;
}

export interface CategoriaFin {
  id: string;
  name: string;
  kind: 'despesa' | 'receita';
  color: string | null;
  monthly_budget_cents?: number | null;
}

export const CATEGORIAS_PADRAO: { name: string; kind: CategoriaFin['kind']; color: string }[] = [
  { name: 'Mercado', kind: 'despesa', color: '#7fd8ff' },
  { name: 'Transporte', kind: 'despesa', color: '#5cf2d6' },
  { name: 'Moradia', kind: 'despesa', color: '#b58cff' },
  { name: 'Contas', kind: 'despesa', color: '#ffc56b' },
  { name: 'Lazer', kind: 'despesa', color: '#ff6b81' },
  { name: 'Saúde', kind: 'despesa', color: '#8eb4ff' },
  { name: 'Salário', kind: 'receita', color: '#5cf2d6' },
];
export interface PainelFinancas {
  mes: string;
  contas: (ContaFin & { saldo: number })[];
  resumo: ReturnType<typeof resumoMes>;
  aVencer: ReturnType<typeof aVencer>;
  recentes: Lancamento[];
  fixas: Fixa[];
  /** Tudo o que entra na dívida do cartão (sem filtro de mês). */
  todos: Lancamento[];
}

const MOEDAS_FIN = ['BRL', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'ARS', 'CNY'];
function moedaFin(v: string | null | undefined): string {
  const s = (v ?? 'BRL').trim().toUpperCase();
  return MOEDAS_FIN.includes(s) ? s : 'BRL';
}

export function criarFinancas(sb: SupabaseClient, hoje: () => string) {
  const falhou = (e: { message: string } | null) => {
    if (e) throw new Error(e.message);
  };
  const recibo = async (action: string, tabela: string, antes: { id: string } | null, depois: { id: string } | null) => {
    const { data } = await sb.from('undo_receipts').insert({ action, entity_type: tabela, entity_id: (depois ?? antes)?.id, before: antes, after: depois }).select('id').single();
    return (data as { id: string } | null)?.id ?? null;
  };
  const mudar = async (tabela: string, id: string, m: Record<string, unknown>, acao: string) => {
    const { data: antes, error: e1 } = await sb.from(tabela).select('*').eq('id', id).single();
    falhou(e1);
    const { data, error } = await sb.from(tabela).update(m).eq('id', id).select('*').single();
    falhou(error);
    return recibo(acao, tabela, antes, data);
  };

  const api = {
    async contas(): Promise<ContaFin[]> {
      const pedir = (campos: string) => sb.from('fin_accounts').select(campos).is('deleted_at', null).eq('archived', false).order('created_at');
      let { data, error } = await pedir(CAMPOS_C);
      if (error && colunaNova(error.message)) ({ data, error } = await pedir(CAMPOS_C_SEM_DATA));
      falhou(error);
      return (data ?? []) as unknown as ContaFin[];
    },

    async fixas(): Promise<Fixa[]> {
      const pedir = (campos: string) => sb.from('fin_recurring').select(campos).is('deleted_at', null).order('day_of_month');
      let { data, error } = await pedir(CAMPOS_F);
      if (error && /starts_on|schema cache|Could not find/i.test(error.message)) {
        const deNovo = await pedir(CAMPOS_F.replace(', starts_on', ''));
        data = deNovo.data;
        error = deNovo.error;
      }
      falhou(error);
      return (data ?? []) as unknown as Fixa[];
    },

    async lancamentos(de?: string, ate?: string): Promise<Lancamento[]> {
      let q = sb.from('fin_transactions').select(CAMPOS_L).is('deleted_at', null);
      if (de) q = q.gte('occurred_on', de);
      if (ate) q = q.lte('occurred_on', ate);
      const { data, error } = await q.order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(2000);
      falhou(error);
      return (data ?? []) as Lancamento[];
    },

    /** Tudo o que a aba mostra de um mês ("AAAA-MM"; padrão: o atual). Sem internet: lança erro. */
    async painel(mes = mesDe(hoje())): Promise<PainelFinancas> {
      const de = `${mes}-01`;
      const fim = somarMeses(de, 0, 31);
      const [contas, fixas, todos] = await Promise.all([api.contas(), api.fixas(), api.lancamentos()]);
      const doMes = todos.filter((l) => mesDe(l.occurred_on) === mes);
      return {
        mes,
        contas: contas.map((c) => ({ ...c, saldo: saldoConta(c, todos) })),
        resumo: resumoMes(doMes, mes),
        aVencer: aVencer(todos, fixas, de, fim),
        recentes: doMes.slice(0, 60),
        fixas,
        todos,
      };
    },

    /** Despesa ou receita; parcelada vira uma por mês. No cartão fica em aberto até pagar a fatura. */
    async registrar(n: NovoLancamento): Promise<void> {
      const contas = n.account_id ? await api.contas() : [];
      const cartao = contas.find((c) => c.id === n.account_id && c.kind === 'cartao') ?? null;
      const q = Math.max(1, Math.min(n.parcelas ?? 1, 72));
      const grupo = q > 1 ? novoId() : null;
      for (const p of parcelar(n.amount_cents, q, n.occurred_on)) {
        const emAberto = !!cartao || n.paid === false || p.data > hoje();
        const { data, error } = await sb.from('fin_transactions').insert({
          kind: n.kind, amount_cents: p.valor, description: n.description.trim().slice(0, 200), category: n.category?.trim() || null,
          account_id: n.account_id ?? null, occurred_on: p.data, paid: !emAberto,
          due_on: cartao ? faturaDaCompra(cartao, p.data).vencimento : emAberto ? p.data : null,
          currency: moedaFin(n.currency),
          installment_group: grupo, installment_no: q > 1 ? p.no : null, installment_total: q > 1 ? q : null,
        }).select(CAMPOS_L).single();
        falhou(error);
        await recibo('financas_registrar_lancamento', 'fin_transactions', null, data as Lancamento);
      }
    },

    async marcarPago(id: string, pago = true) {
      await mudar('fin_transactions', id, { paid: pago }, 'financas_marcar_pago');
    },

    /** Conta fixa do mês paga: vira um lançamento pago ligado a ela. */
    async pagarFixa(f: Fixa) {
      const { data, error } = await sb.from('fin_transactions').insert({
        kind: f.kind, amount_cents: f.amount_cents, description: f.description, category: f.category,
        account_id: f.account_id, occurred_on: hoje(), paid: true, recurring_id: f.id,
      }).select(CAMPOS_L).single();
      falhou(error);
      await recibo('financas_marcar_pago', 'fin_transactions', null, data as Lancamento);
    },

    async apagarLancamento(id: string) {
      return mudar('fin_transactions', id, { deleted_at: new Date().toISOString() }, 'financas_apagar');
    },

    /** Volta o lançamento usando o recibo gravado na exclusão e marca o recibo como desfeito. */
    async desfazerRecibo(reciboId: string) {
      const { data: r, error } = await sb.from('undo_receipts').select('*').eq('id', reciboId).is('undone_at', null).maybeSingle();
      falhou(error);
      if (!r) throw new Error('Não há o que desfazer.');
      const antes = r.before as Record<string, unknown> | null;
      const mudanca = antes
        ? Object.fromEntries(Object.entries(antes).filter(([k]) => !['id', 'user_id', 'created_at', 'updated_at'].includes(k)))
        : { deleted_at: new Date().toISOString() };
      const { error: e2 } = await sb.from(r.entity_type as 'fin_transactions').update(mudanca).eq('id', r.entity_id);
      falhou(e2);
      const { error: e3 } = await sb.from('undo_receipts').update({ undone_at: new Date().toISOString() }).eq('id', r.id);
      falhou(e3);
    },

    async salvarConta(c: {
      id?: string; name: string; kind: ContaFin['kind']; opening_balance_cents?: number;
      closing_day?: number | null; due_day?: number | null;
      credit_limit_cents?: number | null; color?: string | null;
      currency?: string | null; brand?: string | null; bank_id?: string | null;
      balance_on?: string | null;
    }) {
      const cor = typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : null;
      const limite = c.kind === 'cartao' && c.credit_limit_cents != null && c.credit_limit_cents >= 0
        ? Math.round(c.credit_limit_cents) : null;
      const linha: Record<string, unknown> = {
        name: c.name.trim().slice(0, 80), kind: c.kind, opening_balance_cents: c.opening_balance_cents ?? 0,
        closing_day: c.kind === 'cartao' ? c.closing_day ?? null : null, due_day: c.kind === 'cartao' ? c.due_day ?? null : null,
      };
      // No cartão, limite e cor entram. Fora dele, ficam vazios. Atualizar sem o campo não apaga o que já estava.
      if (!c.id || c.credit_limit_cents !== undefined) linha.credit_limit_cents = c.kind === 'cartao' ? limite : null;
      if (!c.id || c.color !== undefined) linha.color = c.kind === 'cartao' ? cor : null;
      if (!c.id || c.currency) linha.currency = c.kind === 'cartao' ? 'BRL' : moedaFin(c.currency);
      if (!c.id || c.brand !== undefined) linha.brand = c.kind === 'cartao' ? (c.brand || null) : null;
      if (!c.id || c.bank_id !== undefined) linha.bank_id = c.kind === 'carteira' ? null : (c.bank_id || null);
      if (c.balance_on && /^\d{4}-\d{2}-\d{2}$/.test(c.balance_on)) linha.balance_on = c.balance_on;
      const gravar = async (row: Record<string, unknown>, campos: string) => {
        if (c.id) return mudar('fin_accounts', c.id, row, 'financas_salvar_conta_ou_cartao');
        const { data, error } = await sb.from('fin_accounts').insert(row).select(campos).single();
        falhou(error);
        await recibo('financas_salvar_conta_ou_cartao', 'fin_accounts', null, data as unknown as ContaFin);
      };
      try {
        await gravar(linha, CAMPOS_C);
      } catch (e) {
        if (!linha.balance_on || !colunaNova(e instanceof Error ? e.message : String(e))) throw e;
        const { balance_on: _ignorado, ...resto } = linha;
        await gravar(resto, CAMPOS_C_SEM_DATA);
      }
    },

    async apagarConta(id: string) {
      await mudar('fin_accounts', id, { deleted_at: new Date().toISOString() }, 'financas_apagar');
    },

    async salvarFixa(f: {
      description: string; amount_cents: number; day_of_month: number; kind?: 'despesa' | 'receita';
      account_id?: string | null; category?: string | null; currency?: string | null;
      ends_on?: string | null; total_installments?: number | null; starts_on?: string | null;
    }) {
      const linha: Record<string, unknown> = {
        description: f.description.trim().slice(0, 200), amount_cents: f.amount_cents, day_of_month: f.day_of_month,
        kind: f.kind ?? 'despesa', account_id: f.account_id ?? null, category: f.category?.trim() || 'Contas',
        currency: moedaFin(f.currency), ends_on: f.ends_on ?? null, total_installments: f.total_installments ?? null,
      };
      if (f.starts_on) linha.starts_on = f.starts_on;
      const { data, error } = await sb.from('fin_recurring').insert(linha).select(CAMPOS_F).single();
      falhou(error);
      await recibo('financas_registrar_fixa', 'fin_recurring', null, data as Fixa);
    },

    async categorias(): Promise<CategoriaFin[]> {
      const pedir = (campos: string) => sb.from('fin_categories').select(campos).is('deleted_at', null).order('name');
      let { data, error } = await pedir('id, name, kind, color, monthly_budget_cents');
      if (error && /monthly_budget_cents|schema cache|Could not find/i.test(error.message)) {
        const deNovo = await pedir('id, name, kind, color');
        data = deNovo.data;
        error = deNovo.error;
      }
      falhou(error);
      return (data ?? []) as unknown as CategoriaFin[];
    },

    /** Primeira abertura: sem nenhuma categoria, grava as 7. Sem a tabela, devolve as 7 na memória. */
    async garantirCategoriasPadrao(): Promise<CategoriaFin[]> {
      try {
        const atuais = await api.categorias();
        if (atuais.length) return atuais;
        for (const c of CATEGORIAS_PADRAO) {
          const { error } = await sb.from('fin_categories').insert({ name: c.name, kind: c.kind, color: c.color });
          if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message);
        }
        return await api.categorias();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/fin_categories|schema cache|does not exist|PGRST205|Could not find/i.test(msg)) {
          return CATEGORIAS_PADRAO.map((c) => ({ id: '', name: c.name, kind: c.kind, color: c.color }));
        }
        throw e instanceof Error ? e : new Error(msg);
      }
    },

    async criarCategoria(name: string, kind: CategoriaFin['kind'], color: string | null) {
      const { data, error } = await sb.from('fin_categories').insert({ name, kind, color }).select('id, name, kind, color').single();
      falhou(error);
      await recibo('financas_criar_categoria', 'fin_categories', null, data as CategoriaFin);
      return data as CategoriaFin;
    },

    /** Ortografia no Groq. Se a função ainda não foi publicada, aceita para não travar o dono. */
    async verificarCategoria(nome: string): Promise<{ correta: boolean; sugestao: string }> {
      try {
        const { data, error } = await sb.functions.invoke('ia_conversar', { body: { acao: 'verificar_categoria', nome } });
        const r = data as { correta?: unknown; sugestao?: unknown } | null;
        if (error || !r || typeof r.correta !== 'boolean') return { correta: true, sugestao: nome };
        return { correta: r.correta, sugestao: typeof r.sugestao === 'string' && r.sugestao ? r.sugestao : nome };
      } catch {
        return { correta: true, sugestao: nome };
      }
    },

    async apagarFixa(id: string) {
      await mudar('fin_recurring', id, { deleted_at: new Date().toISOString(), active: false }, 'financas_apagar');
    },
  };
  return api;
}
