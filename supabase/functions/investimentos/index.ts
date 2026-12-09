// Edge Function `investimentos` (com JWT).
// Modo completo: só o dono (secret JARVIS_DONO_ID). Dados do dono são sensíveis: só Groq, nunca Gemini.
// Modo educativo: não lê fin_accounts, fin_transactions nem fin_recurring e não devolve valor por ativo.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { conversar } from '../ia_conversar/provedores.ts';
import {
  aVencer, dividaCartao, mesDe, saldoConta, serieMeses, somarMeses,
  type ContaFin, type FixaFin, type LancamentoFin,
} from '../ia_conversar/financas_regras.ts';
import { hojeSP, somarDias } from '../ia_conversar/recorrencia.ts';
import {
  METODO, PERGUNTAS, PRAZO_IPCA, PRAZO_ROTULO, PROIBIDAS,
  escolher, disponivel, limparTexto, perfilDoQuestionario, reservaAlvo, simular,
  textoIpcaNaSelic, textoPronto, textoReserva,
  type AnaliseCompleta, type AtivoCarteira, type AtivoLista, type AtivoNota, type ClasseId,
  type Criterio, type FatosMotivo, type Perfil,
} from './regras.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const responder = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const SISTEMA = 'Você escreve de 2 a 3 frases em português do Brasil. Use somente os fatos do JSON. Não invente número, data ou nome. Fale em possibilidade e em critérios. Não dê ordem. Não use nenhuma expressão da lista proibidas.';

function reais(cents: number): string {
  const v = Math.abs(Math.round(cents));
  const inteiro = Math.floor(v / 100);
  const frac = String(v % 100).padStart(2, '0');
  const mil = String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${mil},${frac}`;
}

function ehDono(userId: string): boolean {
  const dono = Deno.env.get('JARVIS_DONO_ID');
  return !!dono && dono === userId;
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function moedaBr(v: unknown): boolean {
  const s = String(v ?? 'BRL').trim().toUpperCase();
  return !s || s === 'BRL';
}

interface NotaRow { ticker: string; nota: number; criterios: Criterio[] }
interface AtivoRow { ticker: string; tipo: string; nome: string; setor: string | null; segmento: string | null }
interface IndRow {
  ticker: string;
  preco_cents: number | null;
  vencimento: string | null;
  valor_minimo_cents: number | null;
  taxa: number | null;
}

function ordenar(lista: AtivoLista[]): AtivoLista[] {
  return lista.sort((a, b) => b.nota - a.nota || a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function motivoGroq(fatos: FatosMotivo): Promise<string> {
  const pronto = textoPronto(fatos);
  try {
    // Sensível: a lista de provedores é só o Groq. Gemini não entra.
    const pedido = conversar('groq', [
      { role: 'system', content: SISTEMA },
      {
        role: 'user',
        content: JSON.stringify({
          ticker: fatos.ticker,
          nome: fatos.nome,
          nota: fatos.nota,
          max: fatos.max,
          prazo: fatos.prazo,
          cotas: fatos.cotas ?? null,
          valor_cents: fatos.valor_cents ?? null,
          criterios: fatos.criterios,
          proibidas: PROIBIDAS,
        }),
      },
    ], { temperatura: 0.2, maxTokens: 180, timeoutMs: 5_000 });
    const r = await Promise.race([
      pedido,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6_000)),
    ]);
    if (!r || !r.ok) return pronto;
    const cru = r.texto.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cru || cru.length > 700) return pronto;
    return limparTexto(cru);
  } catch {
    return pronto;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder(405, { erro: 'Use POST.' });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return responder(401, { erro: 'Faça login.' });

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: u, error: erroUser } = await sb.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
  if (erroUser || !u.user) return responder(401, { erro: 'Sessão inválida. Entre de novo.' });
  const user = u.user;

  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { return responder(400, { erro: 'Corpo inválido.' }); }
  const acao = String(corpo.acao ?? '');

  try {
    if (acao === 'modo') {
      return responder(200, { modo: ehDono(user.id) ? 'completo' : 'educativo' });
    }

    if (acao === 'perfil_salvar') {
      const bruto = corpo.respostas;
      if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return responder(400, { erro: 'respostas_invalidas' });
      const respostas: Record<string, string> = {};
      for (const p of PERGUNTAS) {
        const v = (bruto as Record<string, unknown>)[p.id];
        if (typeof v !== 'string' || !p.alternativas.some((a) => a.id === v)) return responder(400, { erro: 'respostas_invalidas' });
        respostas[p.id] = v;
      }
      const perfil = perfilDoQuestionario(respostas);
      const hoje = hojeSP();
      const ja = await sb.from('invest_profiles').select('id').is('deleted_at', null).maybeSingle();
      if (ja.error) return responder(500, { erro: 'falha' });
      if (ja.data?.id) {
        const up = await sb.from('invest_profiles').update({ respostas, perfil, data: hoje }).eq('id', ja.data.id);
        if (up.error) return responder(500, { erro: 'falha' });
      } else {
        const ins = await sb.from('invest_profiles').insert({ user_id: user.id, respostas, perfil, data: hoje });
        if (ins.error) return responder(500, { erro: 'falha' });
      }
      return responder(200, { perfil });
    }

    if (acao === 'simular') {
      const valor = Number(corpo.valor_centavos);
      if (!Number.isInteger(valor) || valor < 10_000 || valor > 1_000_000_000) return responder(400, { erro: 'valor_invalido' });
      const perfilRow = await sb.from('invest_profiles').select('perfil').is('deleted_at', null).maybeSingle();
      if (perfilRow.error) return responder(500, { erro: 'falha' });
      const perfil = perfilRow.data?.perfil as Perfil | undefined;
      if (!perfil) return responder(400, { erro: 'sem_perfil' });
      const mercado = await carregarMercado(sb);
      const divisao = simular(valor, perfil);
      const listas = {
        acoes: ordenar(listaDe(mercado, 'acao')),
        fiis: ordenar(listaDe(mercado, 'fii')),
        tesouro: ordenar(listaDe(mercado, 'tesouro')),
      };
      return responder(200, { divisao, listas, data_dados: mercado.data });
    }

    if (acao === 'historico') {
      if (!ehDono(user.id)) return responder(403, { erro: 'so_dono' });
      const hist = await sb.from('invest_analyses')
        .select('dia, base_cents, metodo')
        .is('deleted_at', null)
        .order('dia', { ascending: false })
        .limit(30);
      if (hist.error) return responder(500, { erro: 'falha' });
      return responder(200, { dias: hist.data ?? [] });
    }

    if (acao === 'analisar') {
      if (!ehDono(user.id)) return responder(403, { erro: 'so_dono' });
      const perfilRow = await sb.from('invest_profiles').select('perfil').is('deleted_at', null).maybeSingle();
      if (perfilRow.error) return responder(500, { erro: 'falha' });
      const perfil = perfilRow.data?.perfil as Perfil | undefined;
      if (!perfil) return responder(400, { erro: 'sem_perfil' });
      const hoje = hojeSP();
      const ja = await sb.from('invest_analyses').select('id, carteira').eq('dia', hoje).is('deleted_at', null).maybeSingle();
      if (ja.error) return responder(500, { erro: 'falha' });
      if (ja.data?.carteira && corpo.refazer !== true) return responder(200, ja.data.carteira);

      const base = await lerBase(sb, hoje);
      const mercado = await carregarMercado(sb);
      const fatias = simular(base.disponivel, perfil);
      const valorDe = (id: ClasseId) => fatias.find((f) => f.classe === id)?.valor ?? 0;
      const notasAcao = notasDaClasse(mercado, 'acao');
      const notasFii = notasDaClasse(mercado, 'fii');
      const precos: Record<string, number> = {};
      for (const [ticker, ind] of mercado.inds) if ((ind.preco_cents ?? 0) > 0) precos[ticker] = ind.preco_cents ?? 0;
      const acoesEsc = escolher(notasAcao, 'acao', valorDe('acao'), precos);
      const fiisEsc = escolher(notasFii, 'fii', valorDe('fii'), precos);
      const titulos = titulosDe(mercado);
      const ipcas = titulos.filter((t) => t.classe === 'ipca' && t.nota >= 7)
        .sort((a, b) => (a.vencimento ?? '9999').localeCompare(b.vencimento ?? '9999'));
      const selics = titulos.filter((t) => t.classe === 'selic' && t.nota >= 7)
        .sort((a, b) => (a.vencimento ?? '9999').localeCompare(b.vencimento ?? '9999'));
      let selicValor = valorDe('selic') + acoesEsc.sobra_cents + fiisEsc.sobra_cents;
      const ipcaPlano = valorDe('ipca');
      let avisoIpca = false;
      if (!ipcas.length && ipcaPlano > 0) {
        selicValor += ipcaPlano;
        avisoIpca = true;
      }

      const ativos: AtivoCarteira[] = [];
      for (const a of acoesEsc.ativos) {
        ativos.push(cardDe(a, 'acao', 'Ações', PRAZO_ROTULO.longo, 10, a.valor_cents, a.cotas));
      }
      for (const a of fiisEsc.ativos) {
        ativos.push(cardDe(a, 'fii', 'FIIs', PRAZO_ROTULO.medio, 8, a.valor_cents, a.cotas));
      }
      const selic = selics[0];
      if (selic && selicValor > 0) {
        ativos.push(cardTitulo(selic, selicValor, PRAZO_ROTULO.curto, avisoIpca ? textoIpcaNaSelic() : null));
      }
      if (ipcas.length && ipcaPlano > 0) {
        const perto = ipcas[0]!;
        const longe = ipcas[ipcas.length - 1]!;
        if (perto.ticker === longe.ticker) {
          ativos.push(cardTitulo(perto, ipcaPlano, PRAZO_IPCA, null));
        } else {
          const metade = Math.floor(ipcaPlano / 2);
          ativos.push(cardTitulo(perto, metade, PRAZO_ROTULO.medio, null));
          ativos.push(cardTitulo(longe, ipcaPlano - metade, PRAZO_ROTULO.longo, null));
        }
      }

      const anteriores = motivosAnteriores(ja.data?.carteira);
      if (!anteriores.size) {
        const ant = await sb.from('invest_analyses').select('carteira').is('deleted_at', null).order('dia', { ascending: false }).limit(1);
        const carteira = ant.data?.[0]?.carteira;
        for (const [k, v] of motivosAnteriores(carteira)) anteriores.set(k, v);
      }
      const inicio = Date.now();
      for (const ativo of ativos) {
        const extra = ativo.motivo;
        // O texto-base não leva valor nem cotas (mudam todo dia e já aparecem no card),
        // e só é reaproveitado se a nota e os critérios cumpridos forem os mesmos.
        const fatos = { ...fatosDe(ativo), valor_cents: null, cotas: null };
        const assinatura = assinaturaDe(ativo);
        const antigo = anteriores.get(ativo.ticker);
        let base: string;
        if (antigo && antigo.assinatura === assinatura) base = limparTexto(antigo.base);
        else if (Date.now() - inicio > 40_000) base = textoPronto(fatos);
        else base = await motivoGroq(fatos);
        let motivo = base;
        const min = mercado.inds.get(ativo.ticker)?.valor_minimo_cents;
        if (min != null && min > 0) motivo = limparTexto(`${motivo} O mínimo informado na fonte deste dia é ${reais(min)}.`);
        if (extra) motivo = limparTexto(`${motivo} ${extra}`);
        ativo.motivo = motivo;
        Object.assign(ativo, { motivo_base: base, assinatura });
      }

      const resposta: AnaliseCompleta = {
        modo: 'completo',
        dia: hoje,
        data_dados: mercado.data,
        perfil,
        base,
        divisao: fatias,
        ativos,
        reserva_motivo: base.para_reserva > 0 ? textoReserva(base.para_reserva, base.reserva_alvo) : null,
      };
      if (ja.data?.id) {
        const up = await sb.from('invest_analyses').update({
          base_cents: base.disponivel, carteira: resposta, metodo: METODO,
        }).eq('id', ja.data.id);
        if (up.error) return responder(500, { erro: 'falha' });
      } else {
        const ins = await sb.from('invest_analyses').insert({
          user_id: user.id, dia: hoje, base_cents: base.disponivel, carteira: resposta, metodo: METODO,
        });
        if (ins.error) return responder(500, { erro: 'falha' });
      }
      return responder(200, resposta);
    }

    return responder(400, { erro: 'acao_invalida' });
  } catch (e) {
    console.error('investimentos', acao, e instanceof Error ? e.message.slice(0, 200) : 'falha');
    return responder(500, { erro: 'falha' });
  }
});

function cardDe(a: AtivoNota & { valor_cents: number; cotas: number }, classe: string, setorClasse: string, prazo: string, max: number, valor: number, cotas: number): AtivoCarteira {
  return {
    ticker: a.ticker, nome: a.nome, classe, setor: a.setor || setorClasse,
    nota: a.nota, max, criterios: a.criterios, valor_cents: valor, cotas, prazo, motivo: '',
  };
}

function cardTitulo(t: { ticker: string; nome: string; setor: string; nota: number; criterios: Criterio[] }, valor: number, prazo: string, extra: string | null): AtivoCarteira {
  return {
    ticker: t.ticker, nome: t.nome, classe: 'tesouro', setor: t.setor,
    nota: t.nota, max: 10, criterios: t.criterios, valor_cents: valor, cotas: null, prazo,
    motivo: extra ?? '',
  };
}

function fatosDe(a: AtivoCarteira): FatosMotivo {
  return {
    ticker: a.ticker, nome: a.nome, nota: a.nota, max: a.max, prazo: a.prazo,
    valor_cents: a.valor_cents, cotas: a.cotas, criterios: a.criterios,
  };
}

function assinaturaDe(a: AtivoCarteira): string {
  return `${a.nota}|${a.criterios.map((c) => (c.ok ? '1' : '0')).join('')}`;
}

/** Só textos-base gravados com assinatura (análises antigas, sem ela, não são reaproveitadas). */
function motivosAnteriores(carteira: unknown): Map<string, { base: string; assinatura: string }> {
  const mapa = new Map<string, { base: string; assinatura: string }>();
  const ativos = (carteira as { ativos?: { ticker?: string; motivo_base?: string; assinatura?: string }[] } | null)?.ativos ?? [];
  for (const a of ativos) {
    if (a.ticker && a.motivo_base && a.assinatura) mapa.set(a.ticker, { base: a.motivo_base, assinatura: a.assinatura });
  }
  return mapa;
}

interface Mercado {
  data: string | null;
  notas: Map<string, NotaRow>;
  inds: Map<string, IndRow>;
  ativos: AtivoRow[];
}

async function carregarMercado(sb: ReturnType<typeof createClient>): Promise<Mercado> {
  const topo = await sb.from('mercado_notas').select('data').order('data', { ascending: false }).limit(1);
  if (topo.error) throw new Error(topo.error.message);
  const data = (topo.data?.[0] as { data?: string } | undefined)?.data ?? null;
  if (!data) return { data: null, notas: new Map(), inds: new Map(), ativos: [] };
  const [notas, inds, ativos] = await Promise.all([
    sb.from('mercado_notas').select('ticker, nota, criterios').eq('data', data),
    sb.from('mercado_indicadores').select('ticker, preco_cents, vencimento, valor_minimo_cents, taxa').eq('data', data),
    sb.from('mercado_ativos').select('ticker, tipo, nome, setor, segmento').eq('ativo', true),
  ]);
  if (notas.error) throw new Error(notas.error.message);
  if (inds.error) throw new Error(inds.error.message);
  if (ativos.error) throw new Error(ativos.error.message);
  const mapaNotas = new Map<string, NotaRow>();
  for (const n of (notas.data ?? []) as NotaRow[]) mapaNotas.set(n.ticker, { ...n, criterios: Array.isArray(n.criterios) ? n.criterios : [] });
  const mapaInd = new Map<string, IndRow>();
  for (const i of (inds.data ?? []) as IndRow[]) mapaInd.set(i.ticker, i);
  return { data, notas: mapaNotas, inds: mapaInd, ativos: (ativos.data ?? []) as AtivoRow[] };
}

function listaDe(m: Mercado, tipo: string): AtivoLista[] {
  const saida: AtivoLista[] = [];
  for (const a of m.ativos) {
    if (a.tipo !== tipo) continue;
    const n = m.notas.get(a.ticker);
    if (!n || n.nota < 7) continue;
    saida.push({ ticker: a.ticker, nome: a.nome, nota: n.nota, criterios: n.criterios });
  }
  return saida;
}

function notasDaClasse(m: Mercado, classe: 'acao' | 'fii'): AtivoNota[] {
  const saida: AtivoNota[] = [];
  for (const a of m.ativos) {
    if (a.tipo !== classe) continue;
    const n = m.notas.get(a.ticker);
    if (!n) continue;
    saida.push({
      ticker: a.ticker, nome: a.nome, setor: a.setor ?? a.segmento ?? '', classe, nota: n.nota, criterios: n.criterios,
    });
  }
  return saida;
}

function titulosDe(m: Mercado) {
  const saida: { ticker: string; nome: string; setor: string; nota: number; criterios: Criterio[]; vencimento: string | null; classe: 'selic' | 'ipca' | 'prefixado' }[] = [];
  for (const a of m.ativos) {
    if (a.tipo !== 'tesouro') continue;
    const n = m.notas.get(a.ticker);
    if (!n) continue;
    const texto = norm(`${a.nome} ${a.setor ?? ''} ${a.segmento ?? ''}`);
    const classe = texto.includes('ipca') ? 'ipca' : texto.includes('prefix') ? 'prefixado' : 'selic';
    saida.push({
      ticker: a.ticker, nome: a.nome, setor: a.setor ?? classe, nota: n.nota, criterios: n.criterios,
      vencimento: m.inds.get(a.ticker)?.vencimento ?? null, classe,
    });
  }
  return saida;
}

async function lerBase(sb: ReturnType<typeof createClient>, hoje: string) {
  const [contasR, lancR, fixasR] = await Promise.all([
    sb.from('fin_accounts').select('*').is('deleted_at', null),
    sb.from('fin_transactions').select('*').is('deleted_at', null).order('occurred_on', { ascending: false }).limit(8000),
    sb.from('fin_recurring').select('*').is('deleted_at', null),
  ]);
  if (contasR.error) throw new Error(contasR.error.message);
  if (lancR.error) throw new Error(lancR.error.message);
  if (fixasR.error) throw new Error(fixasR.error.message);
  const contas = ((contasR.data ?? []) as Record<string, unknown>[])
    .filter((c) => !c.archived && moedaBr(c.currency))
    .map(contaDe);
  const lancs = ((lancR.data ?? []) as Record<string, unknown>[]).filter((l) => moedaBr(l.currency)).map(lancDe);
  const fixas = ((fixasR.data ?? []) as Record<string, unknown>[]).filter((f) => f.active !== false && moedaBr(f.currency)).map(fixaDe);
  let saldo = 0;
  let faturas = 0;
  for (const c of contas) {
    if (c.kind === 'cartao') faturas += dividaCartao(c, lancs);
    else saldo += saldoConta(c, lancs, hoje);
  }
  const ate = somarDias(hoje, 30);
  // Compras no cartão já estão nas faturas: fora do "a vencer" para não descontar duas vezes.
  const cartoes = new Set(contas.filter((c) => c.kind === 'cartao').map((c) => c.id));
  const foraCartao = <T extends { account_id: string | null }>(x: T) => !x.account_id || !cartoes.has(x.account_id);
  const aVencer30 = aVencer(lancs.filter(foraCartao), fixas.filter(foraCartao), hoje, ate).filter((i) => i.kind === 'despesa').reduce((s, i) => s + i.valor, 0);
  const mesFechado = mesDe(somarMeses(hoje, -1));
  const serie = serieMeses(lancs, mesFechado, 3);
  const alvo = reservaAlvo(serie);
  // A carteira real (o que já está em Tesouro) ficou fora deste passo: a reserva atual entra como zero.
  const calc = disponivel({ saldo, aVencer30, faturas, reservaAtual: 0, reservaAlvo: alvo });
  return {
    saldo, a_vencer: aVencer30, faturas,
    reserva_atual: 0, reserva_alvo: alvo,
    para_reserva: calc.paraReserva, disponivel: calc.disponivel,
  };
}

function contaDe(row: Record<string, unknown>): ContaFin {
  const kind = row.kind === 'cartao' || row.kind === 'carteira' ? row.kind : 'conta';
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    kind,
    opening_balance_cents: Number(row.opening_balance_cents) || 0,
    closing_day: row.closing_day == null ? null : Number(row.closing_day),
    due_day: row.due_day == null ? null : Number(row.due_day),
    currency: row.currency == null ? null : String(row.currency),
    balance_on: row.balance_on == null ? null : String(row.balance_on).slice(0, 10),
  };
}

function lancDe(row: Record<string, unknown>): LancamentoFin {
  const kind = row.kind === 'receita' || row.kind === 'transferencia' ? row.kind : 'despesa';
  return {
    id: String(row.id),
    kind,
    amount_cents: Number(row.amount_cents) || 0,
    account_id: row.account_id == null ? null : String(row.account_id),
    to_account_id: row.to_account_id == null ? null : String(row.to_account_id),
    occurred_on: String(row.occurred_on ?? '').slice(0, 10),
    paid: row.paid !== false,
    due_on: row.due_on == null ? null : String(row.due_on).slice(0, 10),
    category: row.category == null ? null : String(row.category),
    description: String(row.description ?? ''),
    recurring_id: row.recurring_id == null ? null : String(row.recurring_id),
    currency: row.currency == null ? null : String(row.currency),
  };
}

function fixaDe(row: Record<string, unknown>): FixaFin {
  return {
    id: String(row.id),
    description: String(row.description ?? ''),
    kind: row.kind === 'receita' ? 'receita' : 'despesa',
    amount_cents: Number(row.amount_cents) || 0,
    day_of_month: Number(row.day_of_month) || 1,
    active: row.active !== false,
    until: row.until == null ? null : String(row.until).slice(0, 10),
    account_id: row.account_id == null ? null : String(row.account_id),
    category: row.category == null ? null : String(row.category),
    ends_on: row.ends_on == null ? null : String(row.ends_on).slice(0, 10),
    starts_on: row.starts_on == null ? null : String(row.starts_on).slice(0, 10),
    total_installments: row.total_installments == null ? null : Number(row.total_installments),
    currency: row.currency == null ? null : String(row.currency),
  };
}
