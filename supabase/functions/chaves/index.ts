// J.A.R.V.I.S. · Edge Function `chaves` (verify_jwt ligado).
// status / salvar / remover. A chave só entra no Vault; a resposta traz status e os 4 últimos caracteres.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { detectarServico, impressao, type Servico } from '../ia_conversar/chaves.ts';
import { donoDoServidor, podeUsarChavesDoServidor } from '../ia_conversar/dono.ts';

const SERVICOS: Servico[] = ['groq', 'gemini', 'tavily'];
const LIMITE_HORA = 20;
const JANELA_MS = 60 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const servico = () => createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

const salvamentos = new Map<string, number[]>();

function podeSalvar(userId: string): boolean {
  const agora = Date.now();
  const recentes = (salvamentos.get(userId) ?? []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= LIMITE_HORA) {
    salvamentos.set(userId, recentes);
    return false;
  }
  recentes.push(agora);
  salvamentos.set(userId, recentes);
  return true;
}

function pareceServico(s: unknown): s is Servico {
  return s === 'groq' || s === 'gemini' || s === 'tavily';
}

async function conferir(servicoChave: Servico, chave: string): Promise<
  { ok: true } | { ok: false; status: number; codigo: string; erro?: string }
> {
  let r: Response;
  try {
    if (servicoChave === 'groq') {
      r = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${chave}` },
        signal: AbortSignal.timeout(8_000),
      });
    } else if (servicoChave === 'gemini') {
      r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': chave },
        signal: AbortSignal.timeout(8_000),
      });
    } else {
      r = await fetch('https://api.tavily.com/usage', {
        headers: { Authorization: `Bearer ${chave}` },
        signal: AbortSignal.timeout(8_000),
      });
    }
  } catch {
    return { ok: false, status: 503, codigo: 'servico_fora' };
  }
  if (r.status === 200) return { ok: true };
  // O Google responde chave errada com 400 API_KEY_INVALID (não 401/403).
  const recusaDoGoogle = servicoChave === 'gemini' && r.status === 400;
  if (r.status === 401 || r.status === 403 || recusaDoGoogle) {
    const texto = await r.text().catch(() => '');
    if (servicoChave === 'gemini' && texto.includes('FREE_TIER_VERIFICATION_REQUIRED')) {
      return {
        ok: false,
        status: 422,
        codigo: 'gemini_verificacao',
        erro: 'O Google pede para confirmar pelo celular: abra o AI Studio e siga o QR code.',
      };
    }
    return { ok: false, status: 422, codigo: 'recusada' };
  }
  return { ok: false, status: 503, codigo: 'servico_fora' };
}

async function recibo(sb: ReturnType<typeof servico>, userId: string, acao: string, qual: Servico) {
  const { error } = await sb.from('undo_receipts').insert({
    user_id: userId,
    action: acao,
    entity_type: 'chave',
    entity_id: null,
    before: null,
    after: { servico: qual },
    irreversible: true,
  });
  if (error) console.warn('chaves: recibo não gravado');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { erro: 'Use POST.' });

  const authorization = req.headers.get('Authorization') ?? '';
  const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
  });
  const { data: u } = await anon.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
  if (!u?.user) return json(401, { erro: 'Faça login.' });

  const corpo = await req.json().catch(() => ({} as { acao?: string; chave?: string; servico?: string }));
  const acao = corpo.acao;
  const sb = servico();
  const dono = podeUsarChavesDoServidor(u.user.id, donoDoServidor());

  if (acao === 'status') {
    if (dono) {
      return json(200, {
        dono: true,
        servicos: {
          groq: { estado: 'servidor' },
          gemini: { estado: 'servidor' },
          tavily: { estado: 'servidor' },
        },
      });
    }
    const { data, error } = await sb.from('user_api_keys')
      .select('servico, status, final')
      .eq('user_id', u.user.id)
      .is('deleted_at', null);
    if (error) return json(503, { codigo: 'servico_fora', erro: 'Não consegui ver suas chaves.' });
    const por = new Map((data ?? []).map((l) => [l.servico as string, l]));
    const servicos: Record<string, { estado: string; final?: string }> = {};
    for (const s of SERVICOS) {
      const linha = por.get(s);
      if (!linha) servicos[s] = { estado: 'falta' };
      else if (linha.status === 'invalida') servicos[s] = { estado: 'invalida', final: linha.final };
      else servicos[s] = { estado: 'ok', final: linha.final };
    }
    return json(200, { dono: false, servicos });
  }

  if (acao === 'remover') {
    if (!pareceServico(corpo.servico)) return json(400, { erro: 'Serviço inválido.' });
    const { error } = await sb.rpc('chave_apagar', { p_user: u.user.id, p_servico: corpo.servico });
    if (error) {
      console.warn('chaves: apagar falhou');
      return json(500, { erro: 'Não consegui remover a chave.' });
    }
    await recibo(sb, u.user.id, 'chaves_remover', corpo.servico);
    return json(200, { ok: true });
  }

  if (acao !== 'salvar') return json(400, { erro: 'Ação inválida.' });

  const chave = String(corpo.chave ?? '').trim();
  if (chave.length < 20 || chave.length > 300 || /\s/.test(chave)) {
    return json(400, { erro: 'A chave precisa ter entre 20 e 300 caracteres, sem espaços.' });
  }
  const qual: Servico = pareceServico(corpo.servico) ? corpo.servico : detectarServico(chave);
  if (!podeSalvar(u.user.id)) {
    return json(429, { codigo: 'limite', erro: 'Muitas tentativas nesta hora. Espere e tente de novo.' });
  }

  const prova = await conferir(qual, chave);
  if (!prova.ok) {
    return json(prova.status, { codigo: prova.codigo, ...(prova.erro ? { erro: prova.erro } : {}) });
  }

  const hash = await impressao(chave);
  const final = chave.slice(-4);
  const guardou = await sb.rpc('chave_guardar', {
    p_user: u.user.id,
    p_servico: qual,
    p_chave: chave,
    p_impressao: hash,
    p_final: final,
  });
  if (guardou.error) {
    if ((guardou.error.message ?? '').includes('chave_em_uso')) {
      return json(409, { codigo: 'chave_em_uso', erro: 'Essa chave já está ligada a outra conta do JARVIS.' });
    }
    console.warn('chaves: guardar falhou');
    return json(500, { erro: 'Não consegui guardar a chave.' });
  }
  await recibo(sb, u.user.id, 'chaves_salvar', qual);
  return json(200, { ok: true, servico: qual, final });
});
