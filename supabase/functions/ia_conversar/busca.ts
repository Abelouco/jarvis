// Pesquisa na web: fachada. O trabalho está em `pesquisa/` (pipeline em 6 fases):
//   entender -> coletar (Tavily, Fandom, Wikipedia, Jina) -> ranquear -> conferir se basta
//   -> escrever (`redigir.ts`) -> verificar frase a frase.
// Tavily é grátis (1.000 créditos/mês, sem cartão); secret TAVILY_API_KEY. Busca avançada = 2 créditos;
// teto por pergunta = 12 créditos (pesquisa/orcamento.ts). Fandom, Wikipedia e Jina não têm custo.
// Os serviços grátis do Gemini e do Groq não oferecem busca na conta gratuita, então a busca
// é feita aqui e a IA só escreve a resposta a partir das passagens encontradas.
import type { Fonte, MensagemIA } from './provedores.ts';
import type { conversar } from './provedores.ts';
import { ChaveRecusada, chaveDe } from './chaves.ts';
import { conversaEhSensivel } from './rota.ts';
import { normalizar } from './sensivel.ts';
import { tavilyBuscar } from './pesquisa/coletar.ts';
import type { PesquisaAnterior } from './pesquisa/entender.ts';
import { CREDITOS_POR_CONSULTA, Orcamento } from './pesquisa/orcamento.ts';
import { pesquisar, type Carregar, type ResultadoPesquisa } from './pesquisa/pipeline.ts';
import { filtrarImagens, type Imagem, type Trecho } from './pesquisa/tipos.ts';

export { filtrarImagens } from './pesquisa/tipos.ts';
export type { Imagem, Trecho } from './pesquisa/tipos.ts';
export { nomePrincipalDaPergunta } from './pesquisa/nome.ts';
export { limitarTotal, trechosFracos } from './pesquisa/pipeline.ts';
export type { PesquisaAnterior } from './pesquisa/entender.ts';

/**
 * Pedido de imagem, mapa ou foto. Aplicar sobre o texto já passado em `normalizar`
 * (sem acento, minúsculas). Só a mensagem atual do dono.
 */
export const PEDE_IMAGEM =
  /\b(imagem|imagens|foto|fotos|figura|ilustracao|mapa|mapas|print|screenshot|desenho|wallpaper|papel de parede|logo|mostr(a|e|ar) (como|a cara|o visual)|como (e|eh) (a cara|o visual)|aparencia)\b/;

function eTrecho(x: unknown): x is Trecho {
  if (!x || typeof x !== 'object') return false;
  const t = x as Trecho;
  return typeof t.url === 'string' && typeof t.conteudo === 'string';
}

/**
 * O que ficou em `web_searches.results`: lista antiga de trechos, ou `{ trechos, imagens }`.
 * Pesquisa antiga, sem imagens, devolve `imagens: []`.
 */
export function lerResultados(results: unknown): { trechos: Trecho[]; imagens: Imagem[] } | null {
  if (Array.isArray(results)) {
    const trechos = results.filter(eTrecho);
    return trechos.length ? { trechos, imagens: [] } : null;
  }
  if (results && typeof results === 'object' && Array.isArray((results as { trechos?: unknown }).trechos)) {
    const trechos = (results as { trechos: unknown[] }).trechos.filter(eTrecho);
    if (!trechos.length) return null;
    return { trechos, imagens: filtrarImagens((results as { imagens?: unknown }).imagens) };
  }
  return null;
}

export function temBusca(): boolean {
  return !!chaveDe('tavily');
}

/** Tamanho máximo de um trecho de antes da v3 (cada trecho podia ter até 2.000 caracteres). */
export const LIMITE_TRECHO = 2_000;

/** Recorta o texto em `limite` caracteres em volta da primeira ocorrência do nome (sem acento). */
export function recortarEmVolta(texto: string, nome: string, limite = LIMITE_TRECHO): string {
  if (texto.length <= limite) return texto;
  const alvo = normalizar(nome).trim();
  if (!alvo) return texto.slice(0, limite);
  let norm = '';
  const origIdx: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const n = normalizar(texto[i]!);
    for (let k = 0; k < n.length; k++) {
      norm += n[k]!;
      origIdx.push(i);
    }
  }
  const posNorm = norm.indexOf(alvo);
  if (posNorm < 0) return texto.slice(0, limite);
  const posOrig = origIdx[posNorm] ?? 0;
  let inicio = Math.max(0, posOrig - Math.floor(limite / 3));
  if (inicio + limite > texto.length) inicio = Math.max(0, texto.length - limite);
  if (inicio > posOrig) inicio = posOrig;
  return texto.slice(inicio, inicio + limite);
}

export type ResultadoBusca = ResultadoPesquisa;

export interface OpcoesBusca {
  imagens?: boolean;
  conversar?: typeof conversar;
  fetch?: typeof fetch;
  tavilyKey?: string;
  /** Conversa sensível: não chama nada (nem Tavily, nem Jina, nem Fandom, nem Wikipedia). */
  sensivel?: boolean;
}

/**
 * Pesquisa (ou reaproveita uma pesquisa anterior) e devolve as passagens numeradas (`trechos`).
 * Conversa sensível (a do dono, não a do assistente) nunca chega à rede: devolve vazio sem chamar `fetch`.
 */
export async function buscar(
  historico: MensagemIA[],
  anteriores: PesquisaAnterior[] = [],
  carregar?: Carregar,
  opcoes: OpcoesBusca = { imagens: false },
): Promise<ResultadoBusca> {
  const pergunta = historico.at(-1)?.content ?? '';
  const sensivel = opcoes.sensivel
    ?? conversaEhSensivel(pergunta, historico.slice(0, -1).map((m) => ({ role: m.role, content: m.content })));
  if (sensivel) {
    return {
      trechos: [], imagens: [], creditos: 0, consultas: [], reusada: null, tempos: { plano: 0, busca: 0 },
      fracos: true, entendimento: null, suficiencia: null, rodadas: 0, orc: new Orcamento(),
    };
  }
  return await pesquisar(historico, anteriores, carregar, opcoes);
}

/** Bloco com os trechos numerados, para a IA responder só com base neles. */
export function blocoTrechos(trechos: Trecho[]): string {
  return [
    'RESULTADOS DA PESQUISA NA WEB (use SOMENTE isto para os fatos; cite pelo número entre colchetes, ex.: [1][3]):',
    ...trechos.map((t, i) => `[${i + 1}] ${t.titulo} (${new URL(t.url).hostname})\n${t.conteudo}`),
  ].join('\n\n');
}

/** Segunda rodada: só imagens, com consultas já prontas (sem plano). */
export async function buscarSoImagens(consultas: string[]): Promise<{ imagens: Imagem[]; creditos: number }> {
  const qs = consultas.filter(Boolean).slice(0, 2);
  const chave = chaveDe('tavily');
  if (!qs.length || !chave) return { imagens: [], creditos: 0 };
  const resultados = await Promise.allSettled(qs.map((q) => tavilyBuscar(q, { imagens: true, soImagens: true, fetch, chave })));
  const creditos = resultados.filter((r) => r.status === 'fulfilled').length * CREDITOS_POR_CONSULTA;
  const imagens: Imagem[] = [];
  const vistas = new Set<string>();
  for (const r of resultados) {
    if (r.status !== 'fulfilled') {
      if (r.reason instanceof ChaveRecusada) throw r.reason;
      continue;
    }
    for (const img of r.value.imagens) {
      if (imagens.length >= 4 || vistas.has(img.url)) continue;
      vistas.add(img.url);
      imagens.push(img);
    }
  }
  return { imagens, creditos };
}

export function fontesDe(trechos: Trecho[]): Fonte[] {
  return trechos.map((t) => ({ titulo: t.titulo || new URL(t.url).hostname, url: t.url }));
}
