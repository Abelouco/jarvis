// Fase 4: conferir se as passagens bastam para responder cada subpergunta.
import type { conversar } from '../provedores.ts';
import { conversarGrande } from './llm.ts';
import { conversar as conversarPadrao } from '../provedores.ts';
import { normalizar } from '../sensivel.ts';
import type { Entendimento } from './entender.ts';
import { MAX_CONSULTAS_RODADA_EXTRA, MODELO_PESQUISA } from './orcamento.ts';
import type { Passagem } from './ranquear.ts';

export interface SubRespondida {
  subpergunta: string;
  respondida: boolean;
  /** Números das passagens que respondem. */
  passagens: number[];
}

export interface Suficiencia {
  /** Cada subpergunta, com a conferência. */
  itens: SubRespondida[];
  faltando: string[];
  /** Até 2 consultas novas para o que faltou. */
  novas_consultas: string[];
  /** Todas as subperguntas respondidas. */
  suficiente: boolean;
  /** False quando a conferência falhou (Groq fora do ar): não se sabe, então não bloqueia a resposta. */
  conferida: boolean;
}

/** Quando a conferência não funciona: segue em frente, mas sem afirmar que respondeu tudo. */
export function suficienciaDesconhecida(ent: Entendimento): Suficiencia {
  return {
    itens: ent.subperguntas.map((s) => ({ subpergunta: s, respondida: true, passagens: [] })),
    faltando: [],
    novas_consultas: [],
    suficiente: true,
    conferida: false,
  };
}

export function blocoPassagensNumeradas(passagens: readonly Passagem[]): string {
  return passagens.map((p, i) => {
    let host = '';
    try {
      host = new URL(p.url).hostname;
    } catch {
      host = p.url;
    }
    return `[${p.n ?? i + 1}] ${p.titulo || host} (${host})\n${p.texto}`;
  }).join('\n\n');
}

/**
 * Valida o JSON do modelo. `jaTentadas` são as consultas já feitas (não repete).
 * Subpergunta que o modelo não mencionou conta como não respondida.
 */
export function lerSuficiencia(
  bruto: unknown, ent: Entendimento, qtdPassagens: number, jaTentadas: readonly string[] = [],
): Suficiencia | null {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const j = bruto as Record<string, unknown>;
  const lista = Array.isArray(j.subperguntas) ? j.subperguntas : Array.isArray(j.itens) ? j.itens : null;
  if (!lista) return null;
  const itens: SubRespondida[] = ent.subperguntas.map((sub, i) => {
    const m = lista[i] as { respondida?: unknown; passagens?: unknown } | undefined;
    const nums = Array.isArray(m?.passagens)
      ? (m!.passagens as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= qtdPassagens)
      : [];
    // Diz que respondeu mas não aponta nenhuma passagem: não vale.
    const respondida = m?.respondida === true && nums.length > 0;
    return { subpergunta: sub, respondida, passagens: nums };
  });
  const faltando = itens.filter((i) => !i.respondida).map((i) => i.subpergunta);
  const ja = new Set(jaTentadas.map((q) => normalizar(q.trim())));
  const novas: string[] = [];
  for (const q of Array.isArray(j.novas_consultas) ? j.novas_consultas : []) {
    if (typeof q !== 'string') continue;
    const t = q.trim().slice(0, 300);
    const chave = normalizar(t);
    if (t.length < 3 || ja.has(chave)) continue;
    ja.add(chave);
    novas.push(t);
    if (novas.length >= MAX_CONSULTAS_RODADA_EXTRA) break;
  }
  return { itens, faltando, novas_consultas: faltando.length ? novas : [], suficiente: faltando.length === 0, conferida: true };
}

export async function conferirSuficiencia(
  ent: Entendimento,
  passagens: readonly Passagem[],
  jaTentadas: readonly string[],
  fnConversar: typeof conversar = conversarPadrao,
): Promise<Suficiencia> {
  const r = await conversarGrande(fnConversar, [
    {
      role: 'system',
      content: [
        'Você confere se as passagens de páginas da web bastam para responder cada subpergunta.',
        'Responda SOMENTE JSON: {"subperguntas": [{"respondida": true|false, "passagens": [números]}, ...], "faltando": ["..."], "novas_consultas": ["..."]}.',
        '- "subperguntas": um item para cada subpergunta, na mesma ordem.',
        '- respondida=true só se alguma passagem diz a resposta de forma explícita (nada de dedução); "passagens" lista os números dela(s).',
        '- Se faltar algo, "novas_consultas": até 2 consultas novas e diferentes das já tentadas (sinônimos, inglês, nome exato do item, página da wiki). Senão [].',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `Pergunta: ${ent.pergunta_completa}`,
        `Subperguntas:\n${ent.subperguntas.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
        `Consultas já tentadas:\n${jaTentadas.map((q) => `- ${q}`).join('\n')}`,
        `PASSAGENS:\n${blocoPassagensNumeradas(passagens)}`,
      ].join('\n\n'),
    },
  ], { json: true, temperatura: 0, maxTokens: 700, modelo: MODELO_PESQUISA });
  if (r.ok) {
    try {
      const j = JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      const s = lerSuficiencia(j, ent, passagens.length, jaTentadas);
      if (s) return s;
    } catch {
      /* cai no desconhecido */
    }
  }
  return suficienciaDesconhecida(ent);
}
