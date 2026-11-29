// Pesquisa na web pelo Tavily (grátis: 1.000 créditos/mês, sem cartão). Secret: TAVILY_API_KEY.
// Busca avançada = 2 créditos. Cada pergunta faz até 2 buscas = até 4 créditos.
// Imagem só entra quando o dono pede: include_images deixa o Tavily mais lento.
// Os serviços grátis do Gemini e do Groq não oferecem busca na conta gratuita, então a busca
// é feita aqui e a IA só escreve a resposta a partir dos trechos encontrados.
import type { Fonte, MensagemIA } from './provedores.ts';
import { conversar } from './provedores.ts';

/**
 * Pedido de imagem, mapa ou foto. Aplicar sobre o texto já passado em `normalizar`
 * (sem acento, minúsculas). Só a mensagem atual do dono.
 */
export const PEDE_IMAGEM =
  /\b(imagem|imagens|foto|fotos|figura|ilustracao|mapa|mapas|print|screenshot|desenho|wallpaper|papel de parede|logo|mostr(a|e|ar) (como|a cara|o visual)|como (e|eh) (a cara|o visual)|aparencia)\b/;

export interface Trecho {
  titulo: string;
  url: string;
  conteudo: string;
}

/** Imagem da pesquisa. A descrição vira o texto alternativo; a URL não vai para o modelo. */
export interface Imagem {
  url: string;
  descricao: string;
}

function imagemHttps(url: string): boolean {
  return url.startsWith('https://') && url.length <= 500;
}

/** No máximo 4 imagens https. A descrição fica em 200 caracteres. */
export function filtrarImagens(lista: unknown): Imagem[] {
  if (!Array.isArray(lista)) return [];
  const out: Imagem[] = [];
  const vistas = new Set<string>();
  for (const item of lista) {
    if (out.length >= 4) break;
    if (!item || typeof item !== 'object') continue;
    const bruto = item as { url?: unknown; description?: unknown; descricao?: unknown };
    const url = typeof bruto.url === 'string' ? bruto.url.trim() : '';
    if (!imagemHttps(url) || vistas.has(url)) continue;
    vistas.add(url);
    const texto = typeof bruto.descricao === 'string' ? bruto.descricao
      : typeof bruto.description === 'string' ? bruto.description : '';
    out.push({ url, descricao: texto.slice(0, 200) });
  }
  return out;
}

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
  return !!Deno.env.get('TAVILY_API_KEY');
}

/** Cada trecho vai cortado; a soma enviada ao modelo não passa daqui. */
const LIMITE_TRECHO = 2_000;
const LIMITE_MODELO = 14_000;

function limitarTrechos(lista: Trecho[]): Trecho[] {
  const out: Trecho[] = [];
  let usado = 0;
  for (const t of lista) {
    if (usado >= LIMITE_MODELO) break;
    const conteudo = t.conteudo.slice(0, Math.min(LIMITE_TRECHO, LIMITE_MODELO - usado));
    if (!conteudo) break;
    usado += conteudo.length;
    out.push(conteudo === t.conteudo ? t : { ...t, conteudo });
  }
  return out;
}

async function tavily(consulta: string, imagens: boolean): Promise<{ trechos: Trecho[]; imagens: Imagem[] }> {
  const chave = Deno.env.get('TAVILY_API_KEY');
  if (!chave) return { trechos: [], imagens: [] };
  const r = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: consulta.slice(0, 380),
      search_depth: 'advanced',
      chunks_per_source: 3,
      max_results: 5,
      include_answer: false,
      include_raw_content: false,
      ...(imagens ? { include_images: true, include_image_descriptions: true } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`tavily ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const json = await r.json();
  const trechos = (json?.results ?? [])
    .filter((x: { url?: string; content?: string }) => x.url && x.content)
    .map((x: { title?: string; url: string; content: string }) => ({
      titulo: (x.title ?? '').slice(0, 140),
      url: x.url,
      conteudo: x.content.slice(0, LIMITE_TRECHO),
    }));
  return { trechos, imagens: imagens ? filtrarImagens(json?.images) : [] };
}

/** Pesquisa já feita antes (tabela web_searches), candidata a ser reaproveitada. */
export interface PesquisaAnterior {
  id: string;
  question: string;
  queries: string;
  created_at: string;
}

interface Plano {
  consultas: string[];
  /** Índice da pesquisa anterior que já responde a pergunta (não precisa pesquisar de novo). */
  reusar: number | null;
}

const dataSP = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/**
 * Decide se dá para reaproveitar uma pesquisa anterior e, se não der, transforma a pergunta
 * (com o contexto da conversa) em duas consultas: uma em português e outra em inglês
 * (wikis de jogos e documentação costumam estar em inglês). Uma chamada só ao Groq.
 */
async function planejar(historico: MensagemIA[], anteriores: PesquisaAnterior[]): Promise<Plano> {
  const pergunta = historico.at(-1)?.content ?? '';
  const contexto = historico.slice(-5, -1).map((m) => `${m.role === 'user' ? 'Dono' : 'Assistente'}: ${m.content.slice(0, 300)}`).join('\n');
  const hoje = dataSP(new Date().toISOString());
  const blocoAnteriores = anteriores.length
    ? `\n\nPESQUISAS ANTERIORES (já feitas; hoje é ${hoje}):\n${anteriores.map((a, i) =>
      `${i + 1}. (${dataSP(a.created_at)}) Pergunta: ${a.question.slice(0, 300)} | Consultas: ${a.queries.replace(/\n/g, ' / ').slice(0, 300)}`).join('\n')}`
    : '';
  const r = await conversar('groq', [
    {
      role: 'system',
      content: [
        'Você planeja a pesquisa na web para responder a pergunta do dono.',
        'Responda SOMENTE JSON: {"reusar": número ou null, "pt": "consulta em português", "en": "consulta em inglês"}.',
        'Consultas curtas e específicas (nomes próprios exatos, sem palavras de enchimento). Use o contexto só para entender a quem a pergunta se refere.',
        'Para jogos, produtos e tecnologia, a segunda consulta é em inglês com os termos originais (ex.: "Medieval Dynasty saddle recipe").',
        'REUSAR: se uma das PESQUISAS ANTERIORES já buscou exatamente o mesmo assunto e a mesma dúvida (mesmo jogo/produto/tema, mesma coisa perguntada, mesmo que com outras palavras), ponha o número dela em "reusar".',
        'Só reuse informação que não muda com o tempo (como algo funciona num jogo, receitas, tutoriais, história, ciência). NUNCA reuse para notícias, preços, clima, placares, cotações, lançamentos, versões ou atualizações, a não ser que a pesquisa anterior seja de hoje.',
        'Se a pergunta pede algo a mais ou diferente do que a anterior buscou, não reuse. Na dúvida, "reusar": null.',
        'Se a pergunta for sobre o próprio J.A.R.V.I.S. (o app, o núcleo, os nós, as abas), não pesquise: devolva consultas vazias.',
      ].join('\n'),
    },
    { role: 'user', content: `${contexto ? `Contexto:\n${contexto}\n\n` : ''}Pergunta: ${pergunta}${blocoAnteriores}` },
  ], { json: true, temperatura: 0, maxTokens: 250 });
  if (r.ok) {
    try {
      const j = JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, '')) as { pt?: unknown; en?: unknown; reusar?: unknown };
      const pt = typeof j.pt === 'string' ? j.pt.trim() : '';
      const en = typeof j.en === 'string' ? j.en.trim() : '';
      const lista = [pt, en].filter((x) => x.length > 2);
      const n = Number(j.reusar);
      const reusar = Number.isInteger(n) && n >= 1 && n <= anteriores.length ? n - 1 : null;
      // O plano pediu para não pesquisar (pergunta sobre o próprio app): 0 crédito, sem Tavily.
      if ('pt' in j && 'en' in j && pt === '' && en === '') return { consultas: [], reusar: null };
      return { consultas: lista.length ? lista : [pergunta], reusar };
    } catch {
      /* usa a pergunta como está */
    }
  }
  return { consultas: [pergunta], reusar: null };
}

export interface ResultadoBusca {
  trechos: Trecho[];
  /** Até 4 imagens https. Sem pedido de imagem, devolve []. */
  imagens: Imagem[];
  /** Créditos do Tavily gastos (0 quando reaproveitou). Avançada = 2 por consulta que deu certo. */
  creditos: number;
  consultas: string[];
  /** id da pesquisa anterior reaproveitada, se foi o caso. */
  reusada: string | null;
  /** ms do plano (Groq) e da ida ao Tavily (ou da leitura reaproveitada). */
  tempos: { plano: number; busca: number };
}

/**
 * Pesquisa (ou reaproveita uma pesquisa anterior) e junta os trechos, sem repetir endereço.
 * `imagens`: só então o Tavily devolve figura. Pesquisa reaproveitada sem esse pedido
 * descarta as imagens guardadas. `carregar` lê os trechos e as imagens de uma pesquisa anterior.
 */
export async function buscar(
  historico: MensagemIA[],
  anteriores: PesquisaAnterior[] = [],
  carregar?: (id: string) => Promise<{ trechos: Trecho[]; imagens: Imagem[] } | null>,
  opcoes: { imagens: boolean } = { imagens: false },
): Promise<ResultadoBusca> {
  const querImagens = opcoes.imagens;
  const tPlano = Date.now();
  const plano = await planejar(historico, anteriores);
  const msPlano = Date.now() - tPlano;
  if (!plano.consultas.length) {
    return { trechos: [], imagens: [], creditos: 0, consultas: [], reusada: null, tempos: { plano: msPlano, busca: 0 } };
  }
  const tBusca = Date.now();
  if (plano.reusar !== null && carregar) {
    const anterior = anteriores[plano.reusar]!;
    const guardados = await carregar(anterior.id).catch(() => null);
    // Pediu imagem e a pesquisa guardada não tem: busca de novo, senão a tela fica sem figura.
    if (guardados?.trechos.length && (!querImagens || guardados.imagens.length > 0)) {
      return {
        trechos: limitarTrechos(guardados.trechos),
        imagens: querImagens ? guardados.imagens : [],
        creditos: 0,
        consultas: plano.consultas,
        reusada: anterior.id,
        tempos: { plano: msPlano, busca: Date.now() - tBusca },
      };
    }
  }
  const qs = plano.consultas;
  // As duas consultas vão juntas: uma não espera a outra.
  const resultados = await Promise.allSettled(qs.map((q) => tavily(q, querImagens)));
  const msBusca = Date.now() - tBusca;
  const creditos = resultados.filter((r) => r.status === 'fulfilled').length * 2;
  const vistos = new Set<string>();
  const trechos: Trecho[] = [];
  const imagens: Imagem[] = [];
  const vistasImg = new Set<string>();
  for (const r of resultados) {
    if (r.status !== 'fulfilled') {
      console.warn('busca: falhou', r.reason instanceof Error ? r.reason.message : r.reason);
      continue;
    }
    for (const t of r.value.trechos) {
      if (vistos.has(t.url)) continue;
      vistos.add(t.url);
      trechos.push(t);
    }
    for (const img of r.value.imagens) {
      if (imagens.length >= 4 || vistasImg.has(img.url)) continue;
      vistasImg.add(img.url);
      imagens.push(img);
    }
  }
  return {
    trechos: limitarTrechos(trechos.slice(0, 10)),
    imagens,
    creditos,
    consultas: qs,
    reusada: null,
    tempos: { plano: msPlano, busca: msBusca },
  };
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
  if (!qs.length) return { imagens: [], creditos: 0 };
  const resultados = await Promise.allSettled(qs.map((q) => tavily(q, true)));
  const creditos = resultados.filter((r) => r.status === 'fulfilled').length * 2;
  const imagens: Imagem[] = [];
  const vistas = new Set<string>();
  for (const r of resultados) {
    if (r.status !== 'fulfilled') continue;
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
