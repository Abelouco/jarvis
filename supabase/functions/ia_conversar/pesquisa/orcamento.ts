// Orçamento de uma pergunta de pesquisa: créditos do Tavily, chamadas das fontes grátis e tempo.
// Tudo o que é número fica aqui em cima, num lugar só.

/** Tavily avançado = 2 créditos por consulta. Teto por pergunta. */
export const TETO_CREDITOS_TAVILY = 12;
export const CREDITOS_POR_CONSULTA = 2;
/** Fandom, Wikipedia e Jina não custam nada, mas têm teto de chamadas por pergunta (cada uma). */
export const TETO_CHAMADAS_FONTE = 6;
/** Tempo total da pesquisa (a Edge Function morre em 150 s). */
export const TETO_MS = 90_000;
/** Depois disso, sem rodadas extras e sem verificação: escreve com o que tem. */
export const LIMITE_EXTRAS_MS = 70_000;
export const MAX_RODADAS = 3;
export const MAX_CONSULTAS_RODADA_1 = 3;
export const MAX_CONSULTAS_RODADA_EXTRA = 2;

/** Passagens que vão para a IA escrever. */
export const MAX_CHARS_PASSAGENS = 24_000;
export const MAX_PASSAGENS_POR_URL = 4;
export const TAMANHO_PASSAGEM = 800;
export const SOBREPOSICAO_PASSAGEM = 150;
/** Texto de uma página que entra no ranqueamento (o resto é cortado). */
export const MAX_CHARS_DOCUMENTO = 120_000;

/** Tempos limite de cada fonte. */
export const TIMEOUT_TAVILY_MS = 20_000;
export const TIMEOUT_MEDIAWIKI_MS = 12_000;
export const TIMEOUT_JINA_MS = 15_000;

/** Modelos do Groq: o forte entende, confere e escreve; o rápido verifica as frases. */
export const MODELO_PESQUISA = 'openai/gpt-oss-120b';
export const MODELO_VERIFICADOR = 'openai/gpt-oss-20b';

/** Mais que isso de frases removidas pela verificação: reescreve uma vez. */
export const LIMITE_FRASES_REMOVIDAS = 0.3;

export const USER_AGENT = 'JARVIS-pesquisa/1.0';

export type FonteSemCusto = 'fandom' | 'wikipedia' | 'jina';

export class Orcamento {
  readonly inicio: number;
  creditos = 0;
  chamadas: Record<FonteSemCusto, number> = { fandom: 0, wikipedia: 0, jina: 0 };
  /** ms gastos em cada fase (somados entre rodadas). */
  fases: Record<string, number> = {};
  private agora: () => number;

  constructor(agora: () => number = Date.now) {
    this.agora = agora;
    this.inicio = agora();
  }

  decorrido(): number {
    return this.agora() - this.inicio;
  }

  /** Passou de 70 s: nada de rodada extra nem verificação. */
  passouDeExtras(): boolean {
    return this.decorrido() >= LIMITE_EXTRAS_MS;
  }

  estourou(): boolean {
    return this.decorrido() >= TETO_MS;
  }

  /** Cabe mais uma consulta avançada do Tavily? */
  podeConsultar(): boolean {
    return this.creditos + CREDITOS_POR_CONSULTA <= TETO_CREDITOS_TAVILY;
  }

  consultasPossiveis(): number {
    return Math.floor((TETO_CREDITOS_TAVILY - this.creditos) / CREDITOS_POR_CONSULTA);
  }

  gastar(creditos: number): void {
    this.creditos += creditos;
  }

  /** Reserva uma chamada da fonte grátis; false quando o teto da pergunta acabou. */
  chamar(fonte: FonteSemCusto): boolean {
    if (this.chamadas[fonte] >= TETO_CHAMADAS_FONTE) return false;
    this.chamadas[fonte] += 1;
    return true;
  }

  async medir<T>(fase: string, fn: () => Promise<T>): Promise<T> {
    const t0 = this.agora();
    try {
      return await fn();
    } finally {
      this.fases[fase] = (this.fases[fase] ?? 0) + (this.agora() - t0);
    }
  }
}
