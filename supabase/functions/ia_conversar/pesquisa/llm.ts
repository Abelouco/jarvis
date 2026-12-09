// Chamadas grandes da pesquisa (conferir, verificar): as passagens passam de 8.000 tokens,
// que é o teto por minuto do Groq grátis (erro 413). Então vão primeiro ao Gemini Flash (contexto grande,
// grátis) e só caem no Groq com o texto cortado. Nunca há conteúdo sensível aqui: a pesquisa só roda
// quando a mensagem atual não é sensível, e o histórico sensível fica fora (`semSensiveis` no index).
import type { conversar, MensagemIA } from '../provedores.ts';
import { chaveDe as chaveDaConta } from '../chaves.ts';

/** Teto de caracteres para caber no Groq grátis (~8.000 tokens por minuto, com folga para a resposta). */
export const MAX_CHARS_GROQ = 16_000;

/** Corta a mensagem mais longa até o total caber em `max` caracteres (o fim das passagens é o menos relevante). */
export function caberNoGroq(mensagens: MensagemIA[], max = MAX_CHARS_GROQ): MensagemIA[] {
  const total = mensagens.reduce((s, m) => s + m.content.length, 0);
  if (total <= max) return mensagens;
  let i = 0;
  mensagens.forEach((m, k) => { if (m.content.length > mensagens[i]!.content.length) i = k; });
  const sobra = Math.max(500, mensagens[i]!.content.length - (total - max));
  return mensagens.map((m, k) => k === i ? { ...m, content: m.content.slice(0, sobra) } : m);
}

/**
 * Ordem dos modelos grátis para texto grande. A cota grátis do `gemini-flash-latest` acaba depois de
 * poucas perguntas (429), então primeiro vêm os modelos com cota diária maior. O Llama 4 Scout no Groq
 * aceita bem mais tokens por minuto que o gpt-oss (8.000), que fica por último, com o texto cortado.
 */
export interface Degrau { provedor: 'gemini' | 'groq'; modelo?: string; maxChars: number; timeoutMs: number }
export const CASCATA: readonly Degrau[] = [
  // O Gemini 2.5 foi aposentado para contas novas (404 em 2026-12-04); o próprio Google indica o 3.5 Flash-Lite.
  { provedor: 'gemini', modelo: 'gemini-3.5-flash-lite', maxChars: 200_000, timeoutMs: 40_000 },
  { provedor: 'gemini', maxChars: 200_000, timeoutMs: 40_000 }, // o Flash preferido da conta (provedores.ts)
  { provedor: 'groq', modelo: 'meta-llama/llama-4-scout-17b-16e-instruct', maxChars: 60_000, timeoutMs: 30_000 },
  { provedor: 'groq', maxChars: MAX_CHARS_GROQ, timeoutMs: 30_000 },
];

/**
 * Degrau que bateu o limite fica de fora por alguns minutos nesta instância (não perde tempo tentando).
 * A marca leva o final da chave da conta: a cota de um usuário esgotada não tira o degrau dos outros.
 */
const esgotadoAte = new Map<string, number>();
const chaveDe = (d: Degrau) => `${d.provedor}/${d.modelo ?? 'padrao'}/${(chaveDaConta(d.provedor) ?? '').slice(-8)}`;
export function degrausLivres(agora = Date.now()): Degrau[] {
  return CASCATA.filter((d) => (esgotadoAte.get(chaveDe(d)) ?? 0) <= agora);
}
export function marcarEsgotado(d: Degrau, segundos: number, agora = Date.now()) {
  esgotadoAte.set(chaveDe(d), agora + Math.min(Math.max(segundos, 30), 3600) * 1000);
}

export async function conversarGrande(
  fn: typeof conversar,
  mensagens: MensagemIA[],
  op: Parameters<typeof conversar>[2] & { modelo?: string },
) {
  const { modelo: _modelo, ...resto } = op ?? {};
  let ultimo: Awaited<ReturnType<typeof conversar>> | null = null;
  for (const d of degrausLivres()) {
    const r = await fn(d.provedor, caberNoGroq(mensagens, d.maxChars), { ...resto, modelo: d.modelo, timeoutMs: d.timeoutMs });
    if (r.ok) return r;
    ultimo = r;
    console.warn('pesquisa: modelo falhou, tentando o próximo', chaveDe(d), r.erro);
    if (r.limite) marcarEsgotado(d, r.esperarSeg);
  }
  return ultimo ?? { ok: false as const, limite: true, esperarSeg: 60, erro: 'todos os modelos da pesquisa sem cota' };
}
