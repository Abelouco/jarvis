// Pesquisa na web pelo Tavily (grátis: 1.000 créditos/mês, sem cartão). Secret: TAVILY_API_KEY.
// Busca avançada = 2 créditos; Extract básico = 1 crédito a cada 5 URLs. Teto por pergunta = 8 créditos.
// Imagem só entra quando o dono pede: include_images deixa o Tavily mais lento.
// Os serviços grátis do Gemini e do Groq não oferecem busca na conta gratuita, então a busca
// é feita aqui e a IA só escreve a resposta a partir dos trechos encontrados.
import type { Fonte, MensagemIA } from './provedores.ts';
import { conversar } from './provedores.ts';
import { normalizar } from './sensivel.ts';

const env = (chave: string): string | undefined =>
  typeof Deno !== 'undefined' ? Deno.env.get(chave) : undefined;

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
  return !!env('TAVILY_API_KEY');
}

/** Cada trecho vai cortado; a soma enviada ao modelo não passa daqui. */
export const LIMITE_TRECHO = 2_000;
const LIMITE_MODELO = 14_000;
const TETO_CREDITOS = 8;

const CONECTORES_NOME = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'of', 'the', 'in', 'on', 'and']);
const ROTULOS_ENTIDADE = new Set([
  'npc', 'dlc', 'mod', 'mods', 'boss', 'mob', 'quest', 'missao', 'item', 'itens',
  'personagem', 'jogo', 'game', 'serie', 'filme', 'anime', 'livro',
]);
const PALAVRAS_COMUNS = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas',
  'qual', 'quais', 'quem', 'onde', 'quando', 'como', 'quanto', 'quanta', 'quantos', 'quantas',
  'por', 'porque', 'que', 'se', 'me', 'te', 'nos', 'vos', 'ele', 'ela', 'eles', 'elas',
  'isso', 'isto', 'aquilo', 'tudo', 'nada', 'algo', 'melhor', 'pior', 'maior', 'menor',
  'exata', 'exato', 'certo', 'certa', 'hoje', 'ontem', 'amanha', 'agora', 'aqui', 'ali', 'la',
  'muito', 'muita', 'mais', 'menos', 'bem', 'mal', 'bom', 'boa', 'novo', 'nova',
  'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nas', 'para', 'pra', 'pro', 'com', 'sem', 'sobre', 'entre', 'ate', 'apos',
  'voce', 'vc', 'jarvis', 'ei', 'oi', 'ola',
  'explique', 'explica', 'diga', 'fale', 'mostre', 'mostra', 'liste', 'lista',
  'pesquise', 'pesquisa', 'procure', 'procura', 'busque', 'busca', 'compare', 'resuma',
  'existe', 'existem', 'tem', 'ha', 'sera', 'pode', 'posso', 'preciso', 'quero', 'saber',
  'fazer', 'conseguir', 'achar', 'encontrar', 'pegar', 'criar', 'usar', 'funciona', 'serve',
]);

/**
 * Extrai o nome próprio principal da pergunta (sem acento, minúsculas), para avaliar se os
 * trechos realmente falam do assunto perguntado e onde recortar textos extraídos.
 */
export function nomePrincipalDaPergunta(pergunta: string): string | null {
  const temMinuscula = /\p{Ll}/u.test(pergunta);
  if (temMinuscula) {
    const grupos: { nome: string; posContexto: boolean }[] = [];
    let atual: string[] = [];
    let inicioGrupo = -1;
    let conectorPendente: string | null = null;
    let fimAnterior = 0;

    const fecharGrupo = () => {
      if (atual.length) {
        const nome = atual.join(' ').trim();
        const antes = normalizar(pergunta.slice(0, inicioGrupo));
        const posContexto = /\b(?:no|na|nos|nas|em)\s+(?:(?:o|a|os|as|jogo|game|serie|filme|anime|livro|mod)\s+)*$/.test(antes)
          || /\b(?:do|da)\s+(?:jogo|game|serie|anime|filme|livro|mod)\s+$/.test(antes);
        if (nome.length >= 3) grupos.push({ nome, posContexto });
      }
      atual = [];
      inicioGrupo = -1;
      conectorPendente = null;
    };

    for (const m of pergunta.matchAll(/[\p{L}\d'’-]+/gu)) {
      const tok = m[0];
      const idx = m.index ?? 0;
      const entre = pergunta.slice(fimAnterior, idx);
      fimAnterior = idx + tok.length;

      const norm = normalizar(tok);
      const ehCap = /\p{Lu}/u.test(tok) && !PALAVRAS_COMUNS.has(norm) && !ROTULOS_ENTIDADE.has(norm);
      if (ehCap) {
        if (atual.length && /^[ \t]+$/.test(entre)) {
          if (conectorPendente) {
            atual.push(conectorPendente, norm);
            conectorPendente = null;
          } else {
            atual.push(norm);
          }
        } else {
          fecharGrupo();
          inicioGrupo = idx;
          atual = [norm];
        }
      } else if (atual.length && !conectorPendente && CONECTORES_NOME.has(norm) && /^[ \t]+$/.test(entre)) {
        conectorPendente = norm;
      } else {
        fecharGrupo();
      }
    }
    fecharGrupo();

    if (grupos.length) {
      return (grupos.find((g) => !g.posContexto) ?? grupos[0]!).nome;
    }
  }

  // Fallback quando a pergunta veio toda em minúsculas (ou CAPS LOCK) após rótulo explícito.
  const m = normalizar(pergunta).match(/\b(?:npc|personagem|boss|chefe|quest|missao|vila|aldeia|cidade)\s+(?:do\s+|da\s+|de\s+)?([a-z0-9'’-]{3,})/);
  if (m?.[1] && !PALAVRAS_COMUNS.has(m[1]) && !ROTULOS_ENTIDADE.has(m[1])) return m[1];
  return null;
}

/** Trechos são fracos quando está vazio ou nenhum trecho cita o nome próprio principal no conteúdo. */
export function trechosFracos(pergunta: string, trechos: readonly Trecho[]): boolean {
  if (!trechos.length) return true;
  const nome = nomePrincipalDaPergunta(pergunta);
  if (!nome) return false;
  return !trechos.some((t) => normalizar(t.conteudo).includes(nome));
}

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

async function tavily(
  consulta: string,
  imagens: boolean,
  dominios?: string[],
  fetchFn: typeof fetch = fetch,
  chaveEnv?: string,
): Promise<{ trechos: Trecho[]; imagens: Imagem[] }> {
  const chave = chaveEnv ?? env('TAVILY_API_KEY');
  if (!chave) return { trechos: [], imagens: [] };
  const doms = (dominios ?? []).map((d) => d.trim()).filter(Boolean).slice(0, 5);
  const r = await fetchFn('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: consulta.slice(0, 380),
      search_depth: 'advanced',
      chunks_per_source: 3,
      max_results: 5,
      include_answer: false,
      include_raw_content: false,
      ...(doms.length ? { include_domains: doms } : {}),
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

async function tavilyExtract(
  urls: string[],
  nomeAlvo: string,
  fetchFn: typeof fetch = fetch,
  chaveEnv?: string,
): Promise<{ url: string; conteudo: string }[]> {
  const lista = urls.filter(Boolean).slice(0, 2);
  if (!lista.length) return [];
  const chave = chaveEnv ?? env('TAVILY_API_KEY');
  if (!chave) return [];
  const r = await fetchFn('https://api.tavily.com/extract', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls: lista, extract_depth: 'basic' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`tavily extract ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const json = await r.json();
  const out: { url: string; conteudo: string }[] = [];
  for (const item of (json?.results ?? []) as { url?: unknown; raw_content?: unknown; content?: unknown }[]) {
    const url = typeof item?.url === 'string' ? item.url : '';
    const bruto = typeof item?.raw_content === 'string' ? item.raw_content
      : typeof item?.content === 'string' ? item.content : '';
    if (!url || !bruto.trim()) continue;
    out.push({ url, conteudo: recortarEmVolta(bruto, nomeAlvo, LIMITE_TRECHO) });
  }
  return out;
}

/** Pesquisa já feita antes (tabela web_searches), candidata a ser reaproveitada. */
export interface PesquisaAnterior {
  id: string;
  question: string;
  queries: string;
  created_at: string;
}

export interface Plano {
  consultas: string[];
  /** Índice da pesquisa anterior que já responde a pergunta (não precisa pesquisar de novo). */
  reusar: number | null;
  /** Até 5 domínios de nicho para filtrar uma das consultas. */
  dominios?: string[];
}

const dataSP = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

function limparDominios(lista: unknown): string[] | undefined {
  if (!Array.isArray(lista)) return undefined;
  const out: string[] = [];
  const vistos = new Set<string>();
  for (const item of lista) {
    if (typeof item !== 'string') continue;
    const d = item.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) || vistos.has(d)) continue;
    vistos.add(d);
    out.push(d);
    if (out.length >= 5) break;
  }
  return out.length ? out : undefined;
}

/**
 * Decide se dá para reaproveitar uma pesquisa anterior e, se não der, transforma a pergunta
 * (com o contexto da conversa) em duas consultas: uma em português e outra em inglês
 * (wikis de jogos e documentação costumam estar em inglês). Uma chamada só ao Groq.
 */
export async function planejar(
  historico: MensagemIA[],
  anteriores: PesquisaAnterior[] = [],
  fnConversar: typeof conversar = conversar,
): Promise<Plano> {
  const pergunta = historico.at(-1)?.content ?? '';
  const contexto = historico.slice(-5, -1).map((m) => `${m.role === 'user' ? 'Dono' : 'Assistente'}: ${m.content.slice(0, 300)}`).join('\n');
  const hoje = dataSP(new Date().toISOString());
  const blocoAnteriores = anteriores.length
    ? `\n\nPESQUISAS ANTERIORES (já feitas; hoje é ${hoje}):\n${anteriores.map((a, i) =>
      `${i + 1}. (${dataSP(a.created_at)}) Pergunta: ${a.question.slice(0, 300)} | Consultas: ${a.queries.replace(/\n/g, ' / ').slice(0, 300)}`).join('\n')}`
    : '';
  const r = await fnConversar('groq', [
    {
      role: 'system',
      content: [
        'Você planeja a pesquisa na web para responder a pergunta do dono.',
        'Responda SOMENTE JSON: {"reusar": número ou null, "pt": "consulta em português", "en": "consulta em inglês", "dominios": ["dominio.com"] ou []}.',
        'Consultas curtas e específicas (nomes próprios exatos, sem palavras de enchimento).',
        'Se a pergunta depende do assunto anterior (jogo, série, produto, lugar), inclua o nome dele nas consultas. Ex.: "localização NPC Dyter" vira pt: "Dyter Medieval Dynasty onde fica" e en: "\"Dyter\" Medieval Dynasty location".',
        'Para jogo, mod ou software: uma das consultas em inglês com o nome entre aspas (ex.: "\"Dyter\" Medieval Dynasty location").',
        '"dominios": no máximo 5 domínios relevantes (sem https://) quando o assunto for de nicho; caso contrário []. Para jogos: ["steamcommunity.com", "fandom.com", "reddit.com", "gamerant.com", "thegamer.com"].',
        'REUSAR: se uma das PESQUISAS ANTERIORES já buscou exatamente o mesmo assunto e a mesma dúvida (mesmo jogo/produto/tema, mesma coisa perguntada, mesmo que com outras palavras), ponha o número dela em "reusar".',
        'Só reuse informação que não muda com o tempo (como algo funciona num jogo, receitas, tutoriais, história, ciência). NUNCA reuse para notícias, preços, clima, placares, cotações, lançamentos, versões ou atualizações, a não ser que a pesquisa anterior seja de hoje.',
        'Se a pergunta pede algo a mais ou diferente do que a anterior buscou, não reuse. Na dúvida, "reusar": null.',
        'Se a pergunta for sobre o próprio J.A.R.V.I.S. (o app, o núcleo, os nós, as abas), não pesquise: devolva consultas vazias.',
      ].join('\n'),
    },
    { role: 'user', content: `${contexto ? `Contexto:\n${contexto}\n\n` : ''}Pergunta: ${pergunta}${blocoAnteriores}` },
  ], { json: true, temperatura: 0, maxTokens: 350 });
  if (r.ok) {
    try {
      const j = JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, '')) as {
        pt?: unknown; en?: unknown; reusar?: unknown; dominios?: unknown;
      };
      const pt = typeof j.pt === 'string' ? j.pt.trim() : '';
      const en = typeof j.en === 'string' ? j.en.trim() : '';
      const lista = [pt, en].filter((x) => x.length > 2);
      const n = Number(j.reusar);
      const reusar = Number.isInteger(n) && n >= 1 && n <= anteriores.length ? n - 1 : null;
      const dominios = limparDominios(j.dominios);
      // O plano pediu para não pesquisar (pergunta sobre o próprio app): 0 crédito, sem Tavily.
      if ('pt' in j && 'en' in j && pt === '' && en === '') return { consultas: [], reusar: null };
      return { consultas: lista.length ? lista : [pergunta], reusar, ...(dominios ? { dominios } : {}) };
    } catch {
      /* usa a pergunta como está */
    }
  }
  return { consultas: [pergunta], reusar: null };
}

async function planejarSegundaRodada(
  pergunta: string,
  contexto: string,
  anteriores: string[],
  fnConversar: typeof conversar = conversar,
): Promise<string[]> {
  const r = await fnConversar('groq', [
    {
      role: 'system',
      content: [
        'As primeiras consultas não acharam o alvo nos trechos.',
        'Gere até 2 consultas novas e diferentes para achar a resposta: tente sinônimos, inglês, nome da missão/quest, wiki ou o nome exato entre aspas.',
        'Responda SOMENTE JSON: {"consultas": ["consulta 1", "consulta 2"]}.',
        'Não repita nenhuma das consultas já tentadas.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `${contexto ? `Contexto:\n${contexto}\n\n` : ''}Pergunta: ${pergunta}\nJá tentadas:\n${anteriores.map((q) => `- ${q}`).join('\n')}`,
    },
  ], { json: true, temperatura: 0, maxTokens: 180 });
  if (!r.ok) return [];
  try {
    const j = JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, '')) as { consultas?: unknown; pt?: unknown; en?: unknown };
    const brutas = Array.isArray(j.consultas) ? j.consultas : [j.pt, j.en];
    const ja = new Set(anteriores.map((x) => normalizar(x.trim())));
    const novas: string[] = [];
    for (const item of brutas) {
      if (typeof item !== 'string') continue;
      const q = item.trim();
      const norm = normalizar(q);
      if (q.length <= 2 || ja.has(norm)) continue;
      ja.add(norm);
      novas.push(q);
      if (novas.length >= 2) break;
    }
    return novas;
  } catch {
    return [];
  }
}

export interface ResultadoBusca {
  trechos: Trecho[];
  /** Até 4 imagens https. Sem pedido de imagem, devolve []. */
  imagens: Imagem[];
  /** Créditos do Tavily gastos (0 quando reaproveitou). Máximo 8 por pergunta. */
  creditos: number;
  consultas: string[];
  /** id da pesquisa anterior reaproveitada, se foi o caso. */
  reusada: string | null;
  /** ms do plano (Groq) e da ida ao Tavily (ou da leitura reaproveitada). */
  tempos: { plano: number; busca: number };
  /** True quando os trechos finais continuam sem citar o nome próprio principal da pergunta. */
  fracos: boolean;
}

export interface OpcoesBusca {
  imagens?: boolean;
  conversar?: typeof conversar;
  fetch?: typeof fetch;
  tavilyKey?: string;
}

/**
 * Pesquisa (ou reaproveita uma pesquisa anterior) e junta os trechos, sem repetir endereço.
 * Se os trechos vierem fracos (sem o nome próprio principal), faz 2ª rodada (até 2 consultas) e,
 * se continuar fraco e houver URL com o nome no título, extrai o trecho com Tavily Extract.
 * Teto rígido de 8 créditos por pergunta.
 */
export async function buscar(
  historico: MensagemIA[],
  anteriores: PesquisaAnterior[] = [],
  carregar?: (id: string) => Promise<{ trechos: Trecho[]; imagens: Imagem[] } | null>,
  opcoes: OpcoesBusca = { imagens: false },
): Promise<ResultadoBusca> {
  const querImagens = !!opcoes.imagens;
  const fnConversar = opcoes.conversar ?? conversar;
  const fnFetch = opcoes.fetch ?? fetch;
  const chave = opcoes.tavilyKey ?? env('TAVILY_API_KEY') ?? (opcoes.fetch ? 'test-key' : undefined);
  const pergunta = historico.at(-1)?.content ?? '';
  const contexto = historico.slice(-5, -1).map((m) => `${m.role === 'user' ? 'Dono' : 'Assistente'}: ${m.content.slice(0, 300)}`).join('\n');

  const tPlano = Date.now();
  const plano = await planejar(historico, anteriores, fnConversar);
  const msPlano = Date.now() - tPlano;
  if (!plano.consultas.length) {
    return { trechos: [], imagens: [], creditos: 0, consultas: [], reusada: null, tempos: { plano: msPlano, busca: 0 }, fracos: false };
  }
  const tBusca = Date.now();
  if (plano.reusar !== null && carregar) {
    const anterior = anteriores[plano.reusar]!;
    const guardados = await carregar(anterior.id).catch(() => null);
    // Pediu imagem e a pesquisa guardada não tem (ou a guardada era fraca): busca de novo.
    if (guardados?.trechos.length && !trechosFracos(pergunta, guardados.trechos) && (!querImagens || guardados.imagens.length > 0)) {
      const limitados = limitarTrechos(guardados.trechos);
      return {
        trechos: limitados,
        imagens: querImagens ? guardados.imagens : [],
        creditos: 0,
        consultas: plano.consultas,
        reusada: anterior.id,
        tempos: { plano: msPlano, busca: Date.now() - tBusca },
        fracos: trechosFracos(pergunta, limitados),
      };
    }
  }

  const qs = plano.consultas.slice(0, 2);
  // As duas consultas vão juntas: se houver domínios de nicho, uma usa include_domains e a outra fica aberta.
  const resultados = await Promise.allSettled(
    qs.map((q, i) => tavily(q, querImagens, qs.length > 1 && i === 1 ? plano.dominios : undefined, fnFetch, chave)),
  );
  let creditos = resultados.filter((r) => r.status === 'fulfilled').length * 2;
  const vistos = new Set<string>();
  const trechos: Trecho[] = [];
  const imagens: Imagem[] = [];
  const vistasImg = new Set<string>();
  const consultasUsadas = [...qs];

  const juntarResultados = (lista: PromiseSettledResult<{ trechos: Trecho[]; imagens: Imagem[] }>[]) => {
    for (const r of lista) {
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
  };
  juntarResultados(resultados);

  const nomeAlvo = nomePrincipalDaPergunta(pergunta);
  if (chave && trechosFracos(pergunta, trechos)) {
    const temPromissora = nomeAlvo ? trechos.some((t) => normalizar(t.titulo).includes(nomeAlvo)) : false;
    const reservaExtract = temPromissora ? 1 : 0;
    const maxR2 = Math.min(2, Math.floor((TETO_CREDITOS - creditos - reservaExtract) / 2));
    if (maxR2 > 0) {
      const extras = (await planejarSegundaRodada(pergunta, contexto, consultasUsadas, fnConversar)).slice(0, maxR2);
      if (extras.length) {
        consultasUsadas.push(...extras);
        const r2 = await Promise.allSettled(extras.map((q) => tavily(q, false, undefined, fnFetch, chave)));
        creditos += r2.filter((r) => r.status === 'fulfilled').length * 2;
        juntarResultados(r2);
      }
    }
    if (nomeAlvo && trechosFracos(pergunta, trechos) && creditos + 1 <= TETO_CREDITOS) {
      const urlsPromissoras = trechos
        .filter((t) => normalizar(t.titulo).includes(nomeAlvo))
        .map((t) => t.url)
        .slice(0, 2);
      if (urlsPromissoras.length) {
        try {
          const extraidos = await tavilyExtract(urlsPromissoras, nomeAlvo, fnFetch, chave);
          creditos += 1;
          for (const ex of extraidos) {
            const idx = trechos.findIndex((t) => t.url === ex.url);
            if (idx >= 0) trechos[idx] = { ...trechos[idx]!, conteudo: ex.conteudo };
          }
        } catch (e) {
          console.warn('busca: extract falhou', e instanceof Error ? e.message : e);
        }
      }
    }
  }

  const msBusca = Date.now() - tBusca;
  const ordenados = nomeAlvo
    ? [...trechos.filter((t) => normalizar(t.conteudo).includes(nomeAlvo)), ...trechos.filter((t) => !normalizar(t.conteudo).includes(nomeAlvo))]
    : trechos;
  const finais = limitarTrechos(ordenados.slice(0, 10));
  return {
    trechos: finais,
    imagens,
    creditos,
    consultas: consultasUsadas,
    reusada: null,
    tempos: { plano: msPlano, busca: msBusca },
    fracos: trechosFracos(pergunta, finais),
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
