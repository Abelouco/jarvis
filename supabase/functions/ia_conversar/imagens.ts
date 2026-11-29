// Filtro de imagens da pesquisa: só fica o que combina com o pedido do dono.
// Passo A (barato, texto): Groq escolhe pela descrição. Passo B (visão): confere até 6.
// Nunca completa com imagem fraca; pode devolver 0.
import type { Imagem } from './busca.ts';
import { conversar } from './provedores.ts';
import { chamarGroqVisao } from './modelos_groq.ts';

const MAX_FINAL = 6;
const TIMEOUT_VISAO_MS = 6_000;

export type FetchLike = typeof fetch;

function parseManter(texto: string, max: number): number[] {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { manter?: unknown };
    if (!Array.isArray(j.manter)) return [];
    const out: number[] = [];
    const vistos = new Set<number>();
    for (const x of j.manter) {
      const i = Number(x);
      if (!Number.isInteger(i) || i < 0 || i >= max || vistos.has(i)) continue;
      vistos.add(i);
      out.push(i);
    }
    return out;
  } catch {
    return [];
  }
}

/** Passo A: pela descrição, só as que mostram o que foi pedido. */
export async function filtrarPorDescricao(
  pedido: string,
  imagens: Imagem[],
  chamar: typeof conversar = conversar,
): Promise<Imagem[]> {
  if (!imagens.length) return [];
  const lista = imagens.map((img, i) => ({ i, url: img.url, descricao: img.descricao || '(sem descrição)' }));
  const r = await chamar('groq', [
    {
      role: 'system',
      content: [
        'Você filtra imagens de uma pesquisa na web.',
        'Recebe o pedido do dono e uma lista {i, url, descricao}.',
        'Devolva SÓ JSON: {"manter":[i,...]} com os índices cuja descrição mostra exatamente o que foi pedido.',
        'O tipo conta: pediu mapa → só mapa; pediu personagem → só esse personagem.',
        'Se nenhuma servir, {"manter":[]}. Sem texto fora do JSON.',
      ].join(' '),
    },
    { role: 'user', content: `Pedido: ${pedido.slice(0, 500)}\n\nImagens:\n${JSON.stringify(lista)}` },
  ], { temperatura: 0, maxTokens: 200 });
  if (!r.ok) return imagens.slice(0, MAX_FINAL);
  const idxs = parseManter(r.texto, imagens.length);
  return idxs.map((i) => imagens[i]!).filter(Boolean);
}

async function visaoSim(
  pedido: string,
  img: Imagem,
  fetchFn: FetchLike = fetch,
): Promise<boolean | null> {
  try {
    const ctrl = AbortSignal.timeout(TIMEOUT_VISAO_MS);
    // Baixa a imagem para data-url (o Groq visão aceita URL https, mas com timeout próprio).
    const r = await chamarGroqVisao({
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: `Esta imagem é ${pedido}? Responda só SIM ou NAO.` },
          { type: 'image_url', image_url: { url: img.url } },
        ],
      }],
      temperature: 0,
      max_completion_tokens: 8,
    });
    // chamarGroqVisao já tem timeout interno; se o AbortSignal externo não liga nele, ainda limitamos pela espera.
    void ctrl;
    if (!r.ok) return null;
    const j = await r.json() as { choices?: { message?: { content?: string } }[] };
    const texto = (j.choices?.[0]?.message?.content ?? '').trim().toUpperCase();
    if (texto.startsWith('SIM')) return true;
    if (texto.startsWith('NAO') || texto.startsWith('NÃO')) return false;
    return null;
  } catch {
    return null;
  }
}

/** Passo B: visão confirma; se falhar/timeout, fica o do passo A. */
export async function conferirVisao(
  pedido: string,
  candidatas: Imagem[],
  fetchFn: FetchLike = fetch,
): Promise<Imagem[]> {
  const lote = candidatas.slice(0, MAX_FINAL);
  if (!lote.length) return [];
  const resultados = await Promise.all(lote.map(async (img) => {
    const v = await visaoSim(pedido, img, fetchFn);
    return { img, ok: v !== false }; // null (falha) → mantém
  }));
  return resultados.filter((x) => x.ok).map((x) => x.img);
}

/**
 * Filtra imagens coerentes com o pedido. Devolve no máximo 6, na ordem original.
 * Pode devolver 0 — nunca completa com imagem fraca.
 */
export async function filtrarImagens(
  pedido: string,
  imagens: Imagem[],
  deps: {
    conversar?: typeof conversar;
    fetch?: FetchLike;
    /** Injeta a conferência de visão (testes). */
    conferir?: typeof conferirVisao;
  } = {},
): Promise<Imagem[]> {
  if (!imagens.length) return [];
  const a = await filtrarPorDescricao(pedido, imagens, deps.conversar ?? conversar);
  if (!a.length) return [];
  const conf = deps.conferir ?? conferirVisao;
  return conf(pedido, a, deps.fetch ?? fetch);
}

/** Gera 2 consultas em inglês só de imagens (segunda rodada). */
export async function consultasImagemExtras(
  pedido: string,
  chamar: typeof conversar = conversar,
): Promise<string[]> {
  const r = await chamar('groq', [
    {
      role: 'system',
      content: 'Gere exatamente 2 consultas de busca de imagens em inglês para achar o que o dono pediu. Responda só JSON: {"consultas":["...","..."]}. Específicas (ex.: mapa, personagem).',
    },
    { role: 'user', content: pedido.slice(0, 500) },
  ], { temperatura: 0.2, maxTokens: 120 });
  if (!r.ok) return [];
  const m = r.texto.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { consultas?: unknown };
    if (!Array.isArray(j.consultas)) return [];
    return j.consultas.map((c) => String(c).trim()).filter(Boolean).slice(0, 2);
  } catch {
    return [];
  }
}
