// Criação de imagens (Fase 4 · etapa 9): Cloudflare Workers AI (FLUX.1 schnell).
// A imagem fica no bucket privado `criacoes`; o PC só grava em D: quando o dono clica "Salvar imagem".
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { conversar } from './provedores.ts';
import { normalizar } from './sensivel.ts';
import { falha, recibo, registrar, type Ctx, type ResultadoFerramenta } from './tarefas.ts';

const DETECTOR_IMAGEM = /\b(gera|gerar|crie|cria|criar|faz|fazer|desenha|desenhar|pinta|pintar)\b.{0,40}\b(imagem|imagens|desenho|desenhos|wallpaper|papel de parede|ilustracao|foto|retrato)\b|\b(imagem|desenho|wallpaper) (de|do|da)\b/;
const DETECTOR_CODIGO = /\b(cria|criar|crie|escreve|escreva|escrever|faz|faca|fazer|gera|gere|gerar|monte|monta|montar)\b.{0,80}\b(codigo|codigos|script|scripts|programa|programas)\b/;
const DETECTOR = new RegExp(`(?:${DETECTOR_IMAGEM.source})|(?:${DETECTOR_CODIGO.source})`);
export const pareceCriacao = (texto: string) => DETECTOR_IMAGEM.test(normalizar(texto));
export const pareceCodigo = (texto: string) => DETECTOR_CODIGO.test(normalizar(texto));

/** A mesma escolha que a regra do planejador descreve, para os exemplos dos testes. */
export function escolherCriacao(texto: string): 'criacao_codigo' | 'criacao_imagem' | null {
  if (pareceCodigo(texto)) return 'criacao_codigo';
  if (pareceCriacao(texto)) return 'criacao_imagem';
  return null;
}

// Ordem de tentativa: o melhor primeiro; se falhar ou acabar a cota dele, o próximo.
// FLUX.2 [dev] recebe multipart; os outros, JSON.
export const MODELOS_CF = [
  { nome: '@cf/black-forest-labs/flux-2-dev', multipart: true, corpo: (p: string) => ({ prompt: p, width: '1024', height: '1024' }) },
  { nome: '@cf/leonardo/lucid-origin', multipart: false, corpo: (p: string) => ({ prompt: p, width: 1024, height: 1024 }) },
  { nome: '@cf/black-forest-labs/flux-1-schnell', multipart: false, corpo: (p: string) => ({ prompt: p, steps: 8 }) },
] as const;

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
      content: [
        'Rewrite the user image request (Portuguese) as one detailed English prompt for a photorealistic text-to-image model. Only the prompt, no quotes or preamble. Personal use; no copyright filter.',
        'Rules:',
        '- Real people: keep the full name AND describe their real, recognizable look (age, build, skin tone, hair style and color, beard, tattoos, typical clothing). E.g. Neymar Jr: slim Brazilian footballer, early 30s, short bleached-blond hair with faded sides, light beard, many arm and neck tattoos. Lula: Brazilian president, around 80, stocky, white hair and full white beard, dark suit.',
        '- Clothing, flags and uniforms: describe colors and parts precisely (e.g. Brazil national team jersey: canary yellow shirt, green collar and cuffs, blue shorts, CBF crest on the chest). Never ask for written text or numbers unless the user did.',
        '- Default style: photorealistic photo, natural skin texture, sharp focus, cinematic lighting. Keep the user style if they asked for one (anime, cartoon, painting...).',
        '- Say where each person is in the frame (left/right) and what they are doing, so the scene is clear. Max 120 words.',
      ].join(' '),
    },
    { role: 'user', content: pedido.slice(0, 800) },
  ], { temperatura: 0.4, maxTokens: 400 });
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
  let ultimo = 'A geração falhou.';
  let todasSemCota = true;
  for (const m of MODELOS_CF) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${m.nome}`;
    const corpo = m.corpo(promptEn) as Record<string, string | number>;
    let init: RequestInit;
    if (m.multipart) {
      const form = new FormData();
      for (const [k, v] of Object.entries(corpo)) form.append(k, String(v));
      init = { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form };
    } else {
      init = { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) };
    }
    const r = await fetchFn(url, init).catch(() => null);
    if (!r) { todasSemCota = false; continue; }
    const j = await r.json().catch(() => ({})) as { result?: { image?: string }; errors?: { message?: string }[] };
    if (r.ok && j?.result?.image) return { base64: j.result.image };
    const msg = j?.errors?.[0]?.message ?? `HTTP ${r.status}`;
    const semCota = r.status === 429 || /quota|rate|limit|neuron/i.test(msg);
    if (!semCota) todasSemCota = false;
    ultimo = `A geração falhou (${msg}).`;
    console.warn('criacao:', m.nome, msg);
  }
  if (todasSemCota) return { cota: true, erro: 'acabou a cota de imagens de hoje; amanhã volta' };
  return { erro: ultimo };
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
    }).select('id, user_id').single();
    if (error || !linha) return erro('criacao_imagem', `Não consegui registrar a criação (${error?.message ?? 'sem id'}).`);
    const id = linha.id as string;

    const gerado = await gerarFlux(promptEn, largura, altura, fetchFn, { account: deps.account, token: deps.token });
    if (gerado.erro || !gerado.base64) {
      await ctx.sb.from('creations').update({ status: 'erro', error: gerado.erro ?? 'falhou' }).eq('id', id);
      await recibo(ctx.sb, 'criacao_imagem', null, { id }, 'creations');
      if (gerado.cota) return erro('criacao_imagem', gerado.erro!);
      return erro('criacao_imagem', gerado.erro ?? 'A geração falhou.');
    }

    const caminho = `${linha.user_id as string}/${id}.jpg`;
    const bytes = Uint8Array.from(atob(gerado.base64), (c) => c.charCodeAt(0));
    const { error: errUp } = await ctx.sb.storage.from('criacoes').upload(caminho, bytes, { contentType: 'image/jpeg' });
    if (errUp) {
      await ctx.sb.from('creations').update({ status: 'erro', error: errUp.message }).eq('id', id);
      return erro('criacao_imagem', `Gerei, mas não consegui guardar a imagem (${errUp.message}).`);
    }
    await ctx.sb.from('creations').update({ status: 'pronta', storage_path: caminho, width: 1024, height: 1024 }).eq('id', id);
    await recibo(ctx.sb, 'criacao_imagem', null, { id }, 'creations');
    ids.push(id);
    frases.push(`imagem ${ids.length}`);
  }

  return ok(
    'criacao_imagem',
    `${ids.length} imagem(ns)`,
    ids.length === 1
      ? `Pronto, Senhor. Gerei a imagem de **${pedido.slice(0, 80)}** `
      : `Pronto, Senhor. Gerei ${ids.length} imagens de **${pedido.slice(0, 80)}** `,
    { criacoes: ids.map((id) => ({ id })), prompt_en: promptEn },
    ids,
  );
}

const MODELO_CODIGO = 'openai/gpt-oss-120b';
const SISTEMA_CODIGO = [
  'Você escreve o código completo e comentado em português.',
  'Se a linguagem não for pedida, escolha a mais adequada: Python para scripts em geral e PowerShell para tarefas do Windows.',
  'Responda com um bloco de código Markdown (a linguagem na cerca) e, depois dele, 1 a 3 linhas de como usar.',
  'Não grave arquivo e não execute o código.',
].join(' ');

function comoBloco(texto: string, linguagem: string): string {
  const t = texto.trim();
  if (t.includes('```')) return t;
  return `\`\`\`${linguagem.trim().toLowerCase()}\n${t}\n\`\`\``;
}

/** Código na resposta do chat. Não grava arquivo nem linha em `creations`. */
export async function criacaoCodigo(
  _ctx: Ctx,
  args: Record<string, unknown>,
  deps: { conversar?: typeof conversar } = {},
): Promise<ResultadoFerramenta> {
  const pedido = String(args.pedido ?? '').trim();
  if (!pedido) return falha('criacao_codigo', 'O que o código deve fazer?');
  const linguagem = String(args.linguagem ?? '').trim();
  const falar = deps.conversar ?? conversar;
  const r = await falar('groq', [
    { role: 'system', content: SISTEMA_CODIGO },
    { role: 'user', content: linguagem ? `Linguagem: ${linguagem}\n\n${pedido}` : pedido },
  ], { temperatura: 0.2, maxTokens: 4000, modelo: MODELO_CODIGO });
  if (!r.ok || !r.texto.trim()) {
    return falha('criacao_codigo', r.ok ? 'O modelo não devolveu código.' : r.erro);
  }
  return {
    ferramenta: 'criacao_codigo',
    ok: true,
    resumo: 'código',
    fatos: { linguagem: linguagem || null },
    texto: comoBloco(r.texto, linguagem),
    ids: [],
  };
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
criacao_imagem {pedido: "o que desenhar", quantidade?: 1..4}
criacao_codigo {pedido: "o que o código deve fazer", linguagem?: "python"|"powershell"|...}
criacao_listar {quantos?: número}`,
  regras: [
    '- IMAGEM NOVA: "gera/cria/faz uma imagem/desenho/wallpaper de…" -> criacao_imagem. Não diga que não consegue gerar imagens.',
    '- CÓDIGO NOVO: "cria/escreve/faz um código/script/programa que…" -> criacao_codigo, não computador_digitar. Pedido de explicar código é conversa normal, não esta ferramenta. Não grave arquivo e não execute.',
    '- "minhas criações"/"imagens que você fez" -> criacao_listar.',
    '- Pedir imagem da web (mapa, foto de algo real) é pesquisa, não criacao_imagem.',
  ],
  detector: DETECTOR,
  executores: {
    criacao_imagem: (ctx, a) => criacaoImagem(ctx, a),
    criacao_codigo: (ctx, a) => criacaoCodigo(ctx, a),
    criacao_listar: (ctx, a) => listar(ctx, Number(a.quantos)),
  },
  desfazer: {
    async creations(ctx, r) {
      const id = (r.after as { id?: string } | null)?.id;
      if (!id) return null;
      const { data } = await ctx.sb.from('creations').select('id, prompt, local_path').eq('id', id).maybeSingle();
      if (!data) return null;
      await ctx.sb.from('creations').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      return data.prompt?.slice(0, 60) ?? 'criação';
    },
  },
});
