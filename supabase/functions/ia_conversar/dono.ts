// As chaves de IA do servidor (Groq, Gemini, Tavily, Cloudflare) são do dono e atendem só a conta dele.
// Secret DONO_USER_ID: sem ele, ninguém usa (falha fechada), para a cota nunca vazar por esquecimento.
// Chaves próprias por conta: docs/chaves-por-usuario.md.

export const MSG_SEM_CHAVE =
  'As chaves de IA deste servidor atendem só a conta do dono. Chaves próprias por conta ainda não estão disponíveis.';

/** true quando o usuário pode gastar as chaves do servidor. */
export function podeUsarChavesDoServidor(userId: string, dono: string | undefined): boolean {
  const d = (dono ?? '').trim();
  return d !== '' && userId === d;
}

/** Lê o secret no Deno. */
export function donoDoServidor(): string | undefined {
  return typeof Deno !== 'undefined' ? Deno.env.get('DONO_USER_ID') : undefined;
}
