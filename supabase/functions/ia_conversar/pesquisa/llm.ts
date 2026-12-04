// Chamadas grandes da pesquisa (conferir, verificar): as passagens passam de 8.000 tokens,
// que é o teto por minuto do Groq grátis (erro 413). Então vão primeiro ao Gemini Flash (contexto grande,
// grátis) e só caem no Groq com o texto cortado. Nunca há conteúdo sensível aqui: a pesquisa só roda
// quando a mensagem atual não é sensível, e o histórico sensível fica fora (`semSensiveis` no index).
import type { conversar, MensagemIA } from '../provedores.ts';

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

export async function conversarGrande(
  fn: typeof conversar,
  mensagens: MensagemIA[],
  op: Parameters<typeof conversar>[2] & { modelo?: string },
) {
  const { modelo, ...resto } = op ?? {};
  const g = await fn('gemini', mensagens, { timeoutMs: 35_000, ...resto });
  if (g.ok) return g;
  console.warn('pesquisa: gemini falhou, tentando o groq com texto cortado', g.erro);
  return await fn('groq', caberNoGroq(mensagens), { ...resto, modelo });
}
