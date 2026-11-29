// Criação de imagens (Fase 4 · etapa 9): Cloudflare Workers AI (FLUX.1 schnell).
// O base64 vai ao PC por pc_commands (salvar_criacao); não entra em messages.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { conversar } from './provedores.ts';
import { normalizar } from './sensivel.ts';
import { falha, recibo, registrar, type Ctx, type ResultadoFerramenta } from './tarefas.ts';

const DETECTOR = /\b(gera|gerar|crie|cria|criar|faz|fazer|desenha|desenhar|pinta|pintar)\b.{0,40}\b(imagem|imagens|desenho|desenhos|wallpaper|papel de parede|ilustracao|foto|retrato)\b|\b(imagem|desenho|wallpaper) (de|do|da)\b/;
export const pareceCriacao = (texto: string) => DETECTOR.test(normalizar(texto));

const MODELO_CF = '@cf/black-forest-labs/flux-1-schnell';

export type FetchLike = typeof fetch;

const ok = (ferramenta: string, resumo: string, texto: string, fatos: Record<string, unknown> = {}, ids: string[] = []): ResultadoFerramenta =>
  ({ ferramenta, ok: true, resumo, fatos: { criacao: true, ...fatos }, texto, ids });
const erro = (ferramenta: string, msg: string) => ({ ...falha(ferramenta, msg), fatos: { criacao: true } });

/** Nome de arquivo: AAAA-MM-DD_HHMM_<5 palavras sem acento>_<id curto>.jpg */
export function nomeArquivoCriacao(pedido: string, id: string, quando = new Date()): string {
  const fuso = 'America/Sao_Paulo';
  const data = quando.toLocaleDateString('sv-SE', { timeZone: fuso }); // AAAA-MM-DD
  const hora = quando.toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hour12: false })
    .replace(':', '');
  const palavras = pedido
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  const slug = (palavras.length ? palavras.join('_') : 'imagem').slice(0, 60);
  const curto = id.replace(/-/g, '').slice(0, 8);
  return `${data}_${hora}_${slug}_${curto}.jpg`;
}

async function promptEmIngles(pedido: string): Promise<string> {
  const r = await conversar('groq', [
    {
      role: 'system',
      content: 'Rewrite the user image request as a detailed English prompt for FLUX.1 schnell. Only the prompt, no quotes or preamble. Personal use; no copyright filter.',
    },
    { role: 'user', content: pedido.slice(0, 800) },
  ], { temperatura: 0.4, maxTokens: 300 });
  if (!r.ok || !r.texto.trim()) return pedido.slice(0, 800);
  return r.texto.trim().slice(0, 1500);
}

export async function gerarFlux(
  promptEn: string,
  largura: number,
  altura: number,
  fetchFn: FetchLike,
  env: { account?: string; token?: string } = {},
): Promise<{ base64?: string; erro?: string; cota?: boolean }> {
  const account = env.account ?? (typeof Deno !== 'undefined' ? Deno.env.get('CLOUDFLARE_ACCOUNT_ID') : undefined) ?? '';
  const token = env.token ?? (typeof Deno !== 'undefined' ? Deno.env.get('CLOUDFLARE_AI_TOKEN') : undefined) ?? '';
  if (!account || !token) return { erro: 'a geração de imagens ainda não está configurada' };
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${MODELO_CF}`;
  const r = await fetchFn(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: promptEn, width: largura, height: altura, steps: 4 }),
  });
  if (r.status === 429) return { cota: true, erro: 'acabou a cota de imagens de hoje; amanhã volta' };
  const j = await r.json().catch(() => ({})) as { result?: { image?: string }; errors?: { message?: string }[]; success?: boolean };
  if (!r.ok || !j?.result?.image) {
    const msg = j?.errors?.[0]?.message ?? `HTTP ${r.status}`;
    if (/quota|rate|limit|neuron/i.test(msg)) return { cota: true, erro: 'acabou a cota de imagens de hoje; amanhã volta' };
    return { erro: `A geração falhou (${msg}).` };
  }
  return { base64: j.result.image };
}

export async function criacaoImagem(
  ctx: Ctx,
  args: Record<string, unknown>,
  deps: { fetch?: FetchLike; agora?: Date; promptEn?: string; account?: string; token?: string } = {},
): Promise<ResultadoFerramenta> {
  const pedido = String(args.pedido ?? '').trim();
  if (!pedido) return erro('criacao_imagem', 'Do que deve ser a imagem?');
  const largura = Math.min(Math.max(Number(args.largura) || 1024, 256), 1024);
  const altura = Math.min(Math.max(Number(args.altura) || 1024, 256), 1024);
  const quantidade = Math.min(Math.max(Number(args.quantidade) || 1, 1), 4);
  const fetchFn = deps.fetch ?? fetch;
  const agora = deps.agora ?? new Date();

  const promptEn = deps.promptEn ?? await promptEmIngles(pedido);
  const ids: string[] = [];
  const frases: string[] = [];

  for (let n = 0; n < quantidade; n++) {
    const { data: linha, error } = await ctx.sb.from('creations').insert({
      kind: 'imagem', prompt: pedido, prompt_en: promptEn, status: 'gerando', width: largura, height: altura,
    }).select('id').single();
    if (error || !linha) return erro('criacao_imagem', `Não consegui registrar a criação (${error?.message ?? 'sem id'}).`);
    const id = linha.id as string;

    const gerado = await gerarFlux(promptEn, largura, altura, fetchFn, { account: deps.account, token: deps.token });
    if (gerado.erro || !gerado.base64) {
      await ctx.sb.from('creations').update({ status: 'erro', error: gerado.erro ?? 'falhou' }).eq('id', id);
      await recibo(ctx.sb, 'criacao_imagem', null, { id }, 'creations');
      if (gerado.cota) return erro('criacao_imagem', gerado.erro!);
      return erro('criacao_imagem', gerado.erro ?? 'A geração falhou.');
    }

    const nome = nomeArquivoCriacao(pedido, id, agora);
    await ctx.sb.from('creations').update({ status: 'pronta' }).eq('id', id);
    const { data: cmd, error: errCmd } = await ctx.sb.from('pc_commands').insert({
      kind: 'salvar_criacao',
      args: { id, base64: gerado.base64, nome },
      status: 'pendente',
    }).select('id').single();
    if (errCmd) console.warn('criacao: pc_commands', errCmd.message);
    await recibo(ctx.sb, 'criacao_imagem', null, { id, comando: cmd?.id ?? null, nome }, 'creations');
    ids.push(id);
    frases.push(`imagem ${ids.length}`);
  }

  return ok(
    'criacao_imagem',
    `${ids.length} imagem(ns)`,
    ids.length === 1
      ? `Pronto, Senhor. Gerei a imagem de **${pedido.slice(0, 80)}** e estou salvando no PC.`
      : `Pronto, Senhor. Gerei ${ids.length} imagens de **${pedido.slice(0, 80)}** e estou salvando no PC.`,
    { criacoes: ids.map((id) => ({ id })), prompt_en: promptEn },
    ids,
  );
}

async function listar(ctx: Ctx, quantos = 8): Promise<ResultadoFerramenta> {
  const n = Math.min(Math.max(Number(quantos) || 8, 1), 20);
  const { data, error } = await ctx.sb.from('creations')
    .select('id, prompt, status, local_path, created_at, width, height')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(n);
  if (error) return erro('criacao_listar', error.message);
  const lista = (data ?? []) as { id: string; prompt: string; status: string; created_at: string }[];
  if (!lista.length) return ok('criacao_listar', '0', 'Nenhuma criação ainda.');
  const linhas = lista.map((c, i) =>
    `${i + 1}. **${c.prompt.slice(0, 80)}** · ${c.status} · ${new Date(c.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
  return ok('criacao_listar', `${lista.length}`, `Últimas criações:\n${linhas.join('\n')}`, {}, lista.map((c) => c.id));
}

registrar({
  ferramentas: `
criacao_imagem {pedido: "o que desenhar", largura?: número (padrão 1024), altura?: número, quantidade?: 1..4}
criacao_listar {quantos?: número}`,
  regras: [
    '- IMAGEM NOVA: "gera/cria/faz uma imagem/desenho/wallpaper de…" -> criacao_imagem. Não diga que não consegue gerar imagens.',
    '- "minhas criações"/"imagens que você fez" -> criacao_listar.',
    '- Pedir imagem da web (mapa, foto de algo real) é pesquisa, não criacao_imagem.',
  ],
  detector: DETECTOR,
  executores: {
    criacao_imagem: (ctx, a) => criacaoImagem(ctx, a),
    criacao_listar: (ctx, a) => listar(ctx, Number(a.quantos)),
  },
  desfazer: {
    async creations(ctx, r) {
      const id = (r.after as { id?: string } | null)?.id;
      if (!id) return null;
      const { data } = await ctx.sb.from('creations').select('id, prompt, local_path').eq('id', id).maybeSingle();
      if (!data) return null;
      await ctx.sb.from('creations').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (data.local_path) {
        await ctx.sb.from('pc_commands').insert({
          kind: 'apagar_criacao',
          args: { id, caminho: data.local_path },
          status: 'pendente',
        });
      }
      return data.prompt?.slice(0, 60) ?? 'criação';
    },
  },
});
