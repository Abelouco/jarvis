// Fase 1: entender a pergunta (com o contexto da conversa) antes de buscar qualquer coisa.
import type { conversar, MensagemIA } from '../provedores.ts';
import { conversar as conversarPadrao } from '../provedores.ts';
import { normalizar } from '../sensivel.ts';
import { MODELO_PESQUISA } from './orcamento.ts';

export type TipoPergunta = 'jogo' | 'software' | 'produto' | 'noticia' | 'pessoa' | 'lugar' | 'ciencia' | 'geral';

const TIPOS: readonly TipoPergunta[] = ['jogo', 'software', 'produto', 'noticia', 'pessoa', 'lugar', 'ciencia', 'geral'];

/** Formato da resposta: cada um tem um molde curto (ver `moldes.ts`). */
export type Formato = 'local' | 'passos' | 'melhor' | 'comparacao' | 'fato' | 'explicacao';
const FORMATOS: readonly Formato[] = ['local', 'passos', 'melhor', 'comparacao', 'fato', 'explicacao'];

export interface Entendimento {
  /** Pergunta sem "isso", "ele", "no jogo": o assunto vem do histórico. */
  pergunta_completa: string;
  assunto: string | null;
  tipo: TipoPergunta;
  /** 1 a 4. */
  subperguntas: string[];
  /** 3 a 5, mistura português e inglês. Vazia = não é para pesquisar (assunto do próprio app). */
  consultas: string[];
  /** Subdomínio Fandom provável (ex.: "medieval-dynasty"). */
  wiki?: string;
  /** Precisa de informação dos últimos meses (notícia, preço, patch). */
  recente: boolean;
  /** Índice (começa em 0) da pesquisa anterior que já responde a pergunta. */
  reusar: number | null;
  /** Como a resposta deve ser: curta e no formato da pergunta. */
  formato: Formato;
  /** True só se o dono pediu detalhe ("detalhe", "explica tudo", "completo", "passo a passo detalhado"). */
  detalhe: boolean;
}

/** Pesquisa já feita antes (tabela web_searches), candidata a ser reaproveitada. */
export interface PesquisaAnterior {
  id: string;
  question: string;
  queries: string;
  created_at: string;
}

const dataSP = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

const palavraInglesa = /\b(how|where|what|which|guide|wiki|location|recipe|craft(ing)?|make|build|best|unlock|requirements?|tutorial|price|release|patch|update)\b/i;

function textos(x: unknown, max: number, tamanho = 200): string[] {
  if (!Array.isArray(x)) return [];
  const out: string[] = [];
  const vistos = new Set<string>();
  for (const item of x) {
    if (typeof item !== 'string') continue;
    const t = item.replace(/\s+/g, ' ').trim().slice(0, tamanho);
    const chave = normalizar(t);
    if (t.length < 3 || vistos.has(chave)) continue;
    vistos.add(chave);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Subdomínio do Fandom: só letras minúsculas, números e hífen. */
export function limparWiki(x: unknown): string | undefined {
  if (typeof x !== 'string') return undefined;
  const w = x.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.fandom\.com.*$/, '');
  return /^[a-z0-9][a-z0-9-]{1,58}$/.test(w) ? w : undefined;
}

/** Formato pela pergunta, sem IA (reserva quando o JSON do modelo falha). */
export function formatoPadrao(pergunta: string): Formato {
  const p = normalizar(pergunta);
  if (/\b(onde|localizacao|fica)\b/.test(p)) return 'local';
  if (/\bcomo (fazer|faco|obter)\b/.test(p)) return 'passos';
  if (/\b(melhor|vale a pena|qual escolher)\b/.test(p)) return 'melhor';
  if (/\b(diferenca|vs)\b|\bou\b.*\?/.test(p)) return 'comparacao';
  if (/\b(o que e|por que|como funciona)\b/.test(p)) return 'explicacao';
  return 'fato';
}

/** O mínimo que ainda dá para pesquisar quando o Groq não responde ou devolve JSON ruim. */
export function entendimentoMinimo(pergunta: string): Entendimento {
  return {
    pergunta_completa: pergunta,
    assunto: null,
    tipo: 'geral',
    subperguntas: [pergunta],
    consultas: [pergunta],
    recente: false,
    reusar: null,
    formato: formatoPadrao(pergunta),
    detalhe: false,
  };
}

/**
 * Valida o JSON do modelo. Devolve null quando não é um objeto; campos ruins viram o mínimo.
 * `pesquisar: false` (ou consultas vazias de propósito) deixa `consultas` vazia: não pesquisa.
 */
export function lerEntendimento(bruto: unknown, pergunta: string, qtdAnteriores = 0): Entendimento | null {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const j = bruto as Record<string, unknown>;
  const completa = typeof j.pergunta_completa === 'string' && j.pergunta_completa.trim().length >= 3
    ? j.pergunta_completa.trim().slice(0, 400)
    : pergunta;
  const assunto = typeof j.assunto === 'string' && j.assunto.trim().length >= 2 ? j.assunto.trim().slice(0, 120) : null;
  const tipo = TIPOS.includes(j.tipo as TipoPergunta) ? (j.tipo as TipoPergunta) : 'geral';
  const sub = textos(j.subperguntas, 4, 240);
  let consultas = textos(j.consultas, 5, 300);
  const n = Number(j.reusar);
  const reusar = Number.isInteger(n) && n >= 1 && n <= qtdAnteriores ? n - 1 : null;
  const formato: Formato = FORMATOS.includes(j.formato as Formato) ? (j.formato as Formato) : formatoPadrao(completa);
  const detalhe = j.detalhe === true;

  // O modelo mandou pesquisar: false, ou as consultas vieram vazias de propósito (pergunta sobre o próprio app).
  const naoPesquisar = j.pesquisar === false || (Array.isArray(j.consultas) && j.consultas.length === 0 && 'consultas' in j && j.pesquisar !== true);
  if (naoPesquisar) {
    return {
      pergunta_completa: completa, assunto, tipo, subperguntas: sub.length ? sub : [completa], consultas: [], recente: false, reusar: null,
      formato, detalhe,
    };
  }

  if (!consultas.length) consultas = [completa];
  // Jogo ou software: pelo menos uma consulta em inglês com o nome.
  if ((tipo === 'jogo' || tipo === 'software') && assunto) {
    const temIngles = consultas.some((c) => palavraInglesa.test(c) && normalizar(c).includes(normalizar(assunto)));
    if (!temIngles && consultas.length < 5) consultas.push(`"${assunto}" ${completa.length < 140 ? 'guide wiki' : 'guide'}`);
    else if (!temIngles) consultas[consultas.length - 1] = `"${assunto}" guide wiki`;
  }
  const wiki = limparWiki(j.wiki);
  return {
    pergunta_completa: completa,
    assunto,
    tipo,
    subperguntas: sub.length ? sub : [completa],
    consultas,
    ...(wiki ? { wiki } : {}),
    recente: j.recente === true,
    reusar,
    formato,
    detalhe,
  };
}

/**
 * Uma chamada ao Groq (gpt-oss-120b, JSON). Se falhar, usa a pergunta como está.
 * Também decide se uma pesquisa anterior já responde (`reusar`) e se nem é caso de pesquisar.
 */
export async function entender(
  historico: MensagemIA[],
  anteriores: PesquisaAnterior[] = [],
  fnConversar: typeof conversar = conversarPadrao,
): Promise<Entendimento> {
  const pergunta = historico.at(-1)?.content ?? '';
  const contexto = historico.slice(-6, -1)
    .map((m) => `${m.role === 'user' ? 'Dono' : 'Assistente'}: ${m.content.slice(0, 400)}`).join('\n');
  const hoje = dataSP(new Date().toISOString());
  const blocoAnteriores = anteriores.length
    ? `\n\nPESQUISAS ANTERIORES (já feitas; hoje é ${hoje}):\n${anteriores.map((a, i) =>
      `${i + 1}. (${dataSP(a.created_at)}) Pergunta: ${a.question.slice(0, 300)} | Consultas: ${a.queries.replace(/\n/g, ' / ').slice(0, 300)}`).join('\n')}`
    : '';
  const r = await fnConversar('groq', [
    {
      role: 'system',
      content: [
        'Você prepara a pesquisa na web para responder a pergunta do dono. Entenda o assunto pelo histórico da conversa.',
        'Responda SOMENTE JSON com estes campos:',
        '{"pesquisar": true, "pergunta_completa": "...", "assunto": "..." ou null, "tipo": "jogo|software|produto|noticia|pessoa|lugar|ciencia|geral", "subperguntas": ["..."], "consultas": ["..."], "wiki": "..." ou null, "recente": true|false, "reusar": número ou null, "formato": "local|passos|melhor|comparacao|fato|explicacao", "detalhe": true|false}',
        '- formato: o tipo de resposta que a pergunta pede. local = onde fica (ex.: "Onde fica o NPC Dyter?"); passos = como fazer (ex.: "Como fazer carne seca?"); melhor = qual é o melhor (ex.: "Qual o melhor item para vender?"); comparacao = diferença ou X ou Y (ex.: "Qual a diferença entre SSD e HD?"); explicacao = o que é, por que, como funciona (ex.: "Como funciona a fotossíntese?"); fato = uma informação direta (ex.: "Quem ganhou a Copa de 2022?").',
        '- detalhe: true só se o dono pediu detalhe ("detalhe", "explica tudo", "completo", "passo a passo detalhado"); senão false.',
        '- pergunta_completa: reescreva a pergunta sem "ele", "isso", "no jogo": o nome do assunto vem do histórico. Ex.: "como fazer carne seca no jogo?" (conversa sobre Medieval Dynasty) vira "Como fazer carne seca no Medieval Dynasty?".',
        '- assunto: o nome próprio principal (jogo, software, produto, pessoa, lugar), como é escrito oficialmente.',
        '- subperguntas: de 1 a 4 perguntas menores que, juntas, respondem tudo. Ex.: ["onde se produz carne seca", "requisitos ou desbloqueio", "como automatizar"].',
        '- consultas: de 3 a 5 consultas curtas e diferentes, misturando português e inglês, com o nome próprio entre aspas quando houver. Nada de palavras de enchimento.',
        '- Jogo ou software: pelo menos uma consulta em inglês com o nome do jogo ou software.',
        '- wiki: só para jogo, o subdomínio provável do Fandom (ex.: "medieval-dynasty" para medieval-dynasty.fandom.com); senão null.',
        '- recente: true só se precisa de informação dos últimos meses (notícia, preço, patch, lançamento, placar).',
        '- reusar: se uma das PESQUISAS ANTERIORES já buscou exatamente o mesmo assunto e a mesma dúvida, ponha o número dela. Só reuse informação que não muda com o tempo (como algo funciona num jogo, receitas, tutoriais, história, ciência). NUNCA para notícias, preços, clima, placares, cotações, lançamentos, versões ou atualizações, a menos que a anterior seja de hoje. Se a pergunta pede algo a mais, não reuse. Na dúvida, null.',
        '- Se a pergunta for sobre o próprio J.A.R.V.I.S. (o app, o núcleo, os nós, as abas), devolva "pesquisar": false e "consultas": [].',
      ].join('\n'),
    },
    { role: 'user', content: `${contexto ? `Contexto:\n${contexto}\n\n` : ''}Pergunta: ${pergunta}${blocoAnteriores}` },
  ], { json: true, temperatura: 0, maxTokens: 700, modelo: MODELO_PESQUISA });
  if (r.ok) {
    try {
      const j = JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      const e = lerEntendimento(j, pergunta, anteriores.length);
      if (e) return e;
    } catch {
      /* usa a pergunta como está */
    }
  }
  return entendimentoMinimo(pergunta);
}
