// Chaves de IA por conta. O dono usa os secrets do servidor. Qualquer outra conta usa só
// o que está no Vault (chave_ler). Fora de comChaves, chaveDe devolve undefined.
import { AsyncLocalStorage } from 'node:async_hooks';
import { donoDoServidor, podeUsarChavesDoServidor } from './dono.ts';

export type Servico = 'groq' | 'gemini' | 'tavily';
export type ServicoOuDono = Servico | 'cloudflare_conta' | 'cloudflare_token';

export type Chaves = Record<ServicoOuDono, string | undefined>;

export type SbChaves = {
  from: (tabela: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        is: (col: string, val: null) => PromiseLike<{
          data: { servico: string; status: string }[] | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const SERVICOS: Servico[] = ['groq', 'gemini', 'tavily'];

const NOMES: Record<Servico, string> = { groq: 'Groq', gemini: 'Gemini', tavily: 'Tavily' };

export class ChaveRecusada extends Error {
  codigo = 'chave_invalida' as const;
  servico: Servico;
  constructor(servico: Servico) {
    super(`A chave do ${NOMES[servico]} foi recusada. Cole uma nova.`);
    this.name = 'ChaveRecusada';
    this.servico = servico;
  }
}

type Meta = { userId: string; sb: SbChaves; dono: boolean };
type Store = { chaves: Chaves; meta?: Meta };

const als = new AsyncLocalStorage<Store>();
const metas = new WeakMap<Chaves, Meta>();

export function detectarServico(chave: string): Servico {
  const c = chave.trim();
  if (c.startsWith('gsk_')) return 'groq';
  if (c.startsWith('tvly-')) return 'tavily';
  return 'gemini';
}

/** SHA-256 hex da chave sem espaços nas pontas. */
export async function impressao(chave: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave.trim()));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function lerAmbiente(nome: string): string | undefined {
  const g = globalThis as { Deno?: { env?: { get: (nome: string) => string | undefined } } };
  return g.Deno?.env?.get(nome);
}

/** Secrets do servidor. Só o ramo do dono chama isto. */
function chavesDoServidor(): Chaves {
  return {
    groq: lerAmbiente('GROQ_API_KEY'),
    gemini: lerAmbiente('GEMINI_API_KEY'),
    tavily: lerAmbiente('TAVILY_API_KEY'),
    cloudflare_conta: lerAmbiente('CLOUDFLARE_ACCOUNT_ID'),
    cloudflare_token: lerAmbiente('CLOUDFLARE_AI_TOKEN'),
  };
}

function vazias(): Chaves {
  return {
    groq: undefined, gemini: undefined, tavily: undefined,
    cloudflare_conta: undefined, cloudflare_token: undefined,
  };
}

/**
 * Dono: secrets do ambiente, inclusive Cloudflare.
 * Outra conta: as 3 chaves por chave_ler. Nunca lê *_API_KEY do ambiente.
 */
export async function carregarChaves(
  sb: SbChaves,
  userId: string,
): Promise<{ ok: true; chaves: Chaves } | { ok: false; faltam: Servico[]; invalidas: Servico[] }> {
  if (podeUsarChavesDoServidor(userId, donoDoServidor())) {
    const chaves = chavesDoServidor();
    metas.set(chaves, { userId, sb, dono: true });
    return { ok: true, chaves };
  }

  const faltam: Servico[] = [];
  const invalidas: Servico[] = [];
  const chaves = vazias();
  const { data, error } = await sb.from('user_api_keys')
    .select('servico, status')
    .eq('user_id', userId)
    .is('deleted_at', null);
  if (error) return { ok: false, faltam: [...SERVICOS], invalidas: [] };

  const porServico = new Map((data ?? []).map((l) => [l.servico, l.status]));
  for (const s of SERVICOS) {
    const status = porServico.get(s);
    if (status === 'invalida') {
      invalidas.push(s);
      continue;
    }
    if (status !== 'ok') {
      faltam.push(s);
      continue;
    }
    const lido = await sb.rpc('chave_ler', { p_user: userId, p_servico: s });
    const valor = typeof lido.data === 'string' ? lido.data : '';
    if (lido.error || !valor.trim()) {
      faltam.push(s);
      continue;
    }
    chaves[s] = valor;
  }
  if (faltam.length || invalidas.length) return { ok: false, faltam, invalidas };
  metas.set(chaves, { userId, sb, dono: false });
  return { ok: true, chaves };
}

export function comChaves<T>(chaves: Chaves, fn: () => Promise<T>): Promise<T> {
  return als.run({ chaves, meta: metas.get(chaves) }, fn);
}

export function chaveDe(s: ServicoOuDono): string | undefined {
  const v = als.getStore()?.chaves[s];
  if (typeof v !== 'string' || !v.trim()) return undefined;
  return v;
}

/** Não faz nada se for o dono. */
export async function marcarInvalida(sb: SbChaves, userId: string, s: Servico): Promise<void> {
  if (podeUsarChavesDoServidor(userId, donoDoServidor())) return;
  await sb.rpc('chave_marcar_invalida', { p_user: userId, p_servico: s });
}

/**
 * 401/403 de uma chave do usuário: marca inválida e interrompe.
 * Chave do dono, ou chamada fora de comChaves: não faz nada.
 */
export async function recusarSeUsuario(servico: Servico): Promise<void> {
  const meta = als.getStore()?.meta;
  if (!meta || meta.dono) return;
  try {
    await marcarInvalida(meta.sb, meta.userId, servico);
  } catch {
    /* a marca falhou; a resposta 403 segue do mesmo jeito */
  }
  throw new ChaveRecusada(servico);
}

export function corpoFaltam(faltam: Servico[], invalidas: Servico[]) {
  return {
    erro: 'Configure suas chaves de IA para usar o JARVIS.',
    codigo: 'faltam_chaves' as const,
    faltam,
    invalidas,
  };
}

export function corpoRecusada(e: ChaveRecusada) {
  return { codigo: 'chave_invalida' as const, servico: e.servico, erro: e.message };
}
