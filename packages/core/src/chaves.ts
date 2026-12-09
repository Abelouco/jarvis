// Aviso quando o servidor recusa o chat por falta de chave. O app escuta `jarvis:faltam-chaves`.

export type ServicoChave = 'groq' | 'gemini' | 'tavily';
export type EstadoChave = 'ok' | 'falta' | 'invalida' | 'servidor';

export type StatusChaves = {
  dono: boolean;
  servicos: Record<ServicoChave, { estado: EstadoChave; final?: string }>;
};

export type CorpoFuncao = {
  codigo?: string;
  erro?: string;
  faltam?: string[];
  invalidas?: string[];
  servico?: string;
};

export async function corpoDoErro(error: unknown): Promise<CorpoFuncao | null> {
  const ctx = (error as { context?: unknown } | null)?.context;
  if (!ctx || typeof ctx !== 'object') return null;
  const resposta = ctx as { clone?: () => { json: () => Promise<unknown> }; json?: () => Promise<unknown> };
  try {
    const j = typeof resposta.clone === 'function'
      ? await resposta.clone().json()
      : typeof resposta.json === 'function'
        ? await resposta.json()
        : null;
    return j && typeof j === 'object' ? j as CorpoFuncao : null;
  } catch {
    return null;
  }
}

/** Dispara o evento se o corpo for faltam_chaves ou chave_invalida. */
export function avisarFaltaDeChaves(corpo: unknown): void {
  if (!corpo || typeof corpo !== 'object') return;
  const c = corpo as CorpoFuncao;
  if (c.codigo !== 'faltam_chaves' && c.codigo !== 'chave_invalida') return;
  const g = globalThis as typeof globalThis & {
    CustomEvent?: typeof CustomEvent;
    dispatchEvent?: (e: Event) => boolean;
  };
  if (typeof g.dispatchEvent !== 'function' || typeof g.CustomEvent !== 'function') return;
  g.dispatchEvent(new g.CustomEvent('jarvis:faltam-chaves', {
    detail: {
      codigo: c.codigo,
      faltam: c.faltam,
      invalidas: c.invalidas,
      servico: c.servico,
      erro: c.erro,
    },
  }));
}
