// Fase 2: coletar páginas em paralelo. Tavily (texto da página inteira), Fandom e Wikipedia
// (API pública do MediaWiki, sem chave) e Jina Reader para páginas que vieram sem texto.
// Falha de uma fonte nunca derruba as outras. Só o texto da pergunta já resolvida sai daqui.
import type { Entendimento } from './entender.ts';
import { ChaveRecusada, recusarSeUsuario } from '../chaves.ts';
import {
  CREDITOS_POR_CONSULTA, MAX_CHARS_DOCUMENTO, Orcamento, TIMEOUT_JINA_MS, TIMEOUT_MEDIAWIKI_MS, TIMEOUT_TAVILY_MS, USER_AGENT,
} from './orcamento.ts';
import { filtrarImagens, type Imagem } from './tipos.ts';

export type OrigemDocumento = 'tavily' | 'fandom' | 'wikipedia' | 'jina';

/** Uma página (ou parte dela) em texto simples, ainda sem recortar em passagens. */
export interface Documento {
  url: string;
  titulo: string;
  texto: string;
  origem: OrigemDocumento;
  /** O texto é a página inteira (e não só o trecho curto do buscador). */
  inteiro: boolean;
}

export interface OpcoesColeta {
  fetch: typeof fetch;
  tavilyKey?: string;
  orc: Orcamento;
  /** Pede imagens ao Tavily na primeira consulta. */
  imagens?: boolean;
}

/** Entre rodadas: o que já foi lido, para não repetir a mesma página. */
export interface EstadoColeta {
  urls: Set<string>;
  fandomLidos: Set<string>;
  wikipediaLidos: Set<string>;
  jinaLidos: Set<string>;
}

export const novoEstado = (): EstadoColeta => ({
  urls: new Set(), fandomLidos: new Set(), wikipediaLidos: new Set(), jinaLidos: new Set(),
});

// ---------- wikitext ----------

/**
 * Wikitext do MediaWiki em texto simples: tira modelos `{{...}}`, comentários, referências,
 * tags HTML e arquivos; `[[a|b]]` vira `b`; links externos viram o rótulo; tabelas viram linhas.
 */
export function wikitextParaTexto(wikitext: string): string {
  let t = wikitext.replace(/\r/g, '');
  t = t.replace(/<!--[\s\S]*?-->/g, '');
  t = t.replace(/<ref\b[^>/]*\/>/gi, '').replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '');
  t = t.replace(/<(script|style|gallery|noinclude|includeonly)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  // Modelos aninhados: tira do mais de dentro para fora.
  for (let i = 0; i < 12 && /\{\{/.test(t); i++) {
    const antes = t;
    t = t.replace(/\{\{[^{}]*\}\}/g, '');
    if (t === antes) break;
  }
  // Sobrou modelo sem fechar: tira só as chaves, o texto fica.
  t = t.replace(/\{\{|\}\}/g, '');
  // Tabelas: cada linha da tabela vira uma linha de texto, células separadas por " | ".
  t = t.split('\n').map((linha) => {
    const l = linha.trim();
    if (l.startsWith('{|') || l.startsWith('|}') || l.startsWith('|+') || /^\|-+/.test(l)) return '';
    if (l.startsWith('|') || l.startsWith('!')) {
      return l.slice(1).split(/\|\||!!/).map((c) => {
        const sem = c.includes('|') && !c.includes('[[') ? c.slice(c.lastIndexOf('|') + 1) : c;
        return sem.trim();
      }).filter(Boolean).join(' | ');
    }
    return linha;
  }).join('\n');
  t = t.replace(/\[\[\s*(?:file|image|imagem|arquivo|category|categoria|media)\s*:(?:[^[\]]|\[\[[^[\]]*\]\])*\]\]/gi, '');
  t = t.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1');
  t = t.replace(/\[(?:https?:)?\/\/\S+\s+([^\]]+)\]/g, '$1').replace(/\[(?:https?:)?\/\/\S+\]/g, '');
  t = t.replace(/'{2,5}/g, '');
  t = t.replace(/^(=+)\s*(.*?)\s*\1\s*$/gm, '$2');
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '');
  t = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  t = t.replace(/^[*#:;]+\s*/gm, (m) => (m.includes('#') ? '1. ' : '- '));
  return t.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- Tavily ----------

export interface ResultadoTavily {
  docs: Documento[];
  imagens: Imagem[];
}

export async function tavilyBuscar(
  consulta: string,
  opc: { imagens?: boolean; recente?: boolean; soImagens?: boolean; fetch: typeof fetch; chave: string },
): Promise<ResultadoTavily> {
  const r = await opc.fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${opc.chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: consulta.slice(0, 380),
      search_depth: 'advanced',
      chunks_per_source: 3,
      max_results: opc.soImagens ? 5 : 6,
      include_answer: false,
      include_raw_content: opc.soImagens ? false : 'markdown',
      ...(opc.recente ? { topic: 'news' } : {}),
      ...(opc.imagens ? { include_images: true, include_image_descriptions: true } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_TAVILY_MS),
  });
  if (r.status === 401 || r.status === 403) await recusarSeUsuario('tavily');
  if (!r.ok) throw new Error(`tavily ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const json = await r.json();
  const docs: Documento[] = [];
  for (const x of (json?.results ?? []) as { title?: string; url?: string; content?: string; raw_content?: string }[]) {
    if (!x?.url || !/^https?:\/\//.test(x.url)) continue;
    const bruto = typeof x.raw_content === 'string' ? x.raw_content.trim() : '';
    const curto = typeof x.content === 'string' ? x.content.trim() : '';
    const texto = (bruto || curto).slice(0, MAX_CHARS_DOCUMENTO);
    if (!texto) continue;
    docs.push({ url: x.url, titulo: (x.title ?? '').slice(0, 140), texto, origem: 'tavily', inteiro: !!bruto });
  }
  return { docs, imagens: opc.imagens ? filtrarImagens(json?.images) : [] };
}

// ---------- MediaWiki (Fandom e Wikipedia) ----------

async function pegarJson(url: string, fetchFn: typeof fetch, timeoutMs: number): Promise<unknown> {
  const r = await fetchFn(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  return await r.json();
}

/** Consulta sem aspas e sem as palavras do assunto (a wiki já é do assunto). */
export function termosParaWiki(consulta: string, assunto: string | null): string {
  let t = consulta.replace(/["“”]/g, ' ');
  if (assunto) t = t.replace(new RegExp(assunto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  return t.replace(/\s+/g, ' ').trim().slice(0, 120);
}

const urlFandom = (wiki: string, titulo: string) =>
  `https://${wiki}.fandom.com/wiki/${encodeURIComponent(titulo.replace(/ /g, '_'))}`;

async function titulosDaBusca(base: string, termos: string, fetchFn: typeof fetch): Promise<string[]> {
  const j = await pegarJson(
    `${base}?action=query&list=search&srsearch=${encodeURIComponent(termos)}&format=json&formatversion=2&srlimit=3`,
    fetchFn, TIMEOUT_MEDIAWIKI_MS,
  ) as { query?: { search?: { title?: string }[] } };
  return (j?.query?.search ?? []).map((x) => x.title ?? '').filter(Boolean);
}

/** Fandom: busca nas páginas da wiki e lê o wikitext das 2 melhores. */
export async function coletarFandom(
  wiki: string, consultas: string[], assunto: string | null,
  opc: OpcoesColeta, estado: EstadoColeta,
): Promise<Documento[]> {
  const base = `https://${wiki}.fandom.com/api.php`;
  const alvos = [...new Set(consultas.map((c) => termosParaWiki(c, assunto)).filter((c) => c.length >= 3))].slice(0, 2);
  const listas: string[][] = [];
  for (const termos of alvos) {
    if (!opc.orc.chamar('fandom')) break;
    try {
      listas.push(await titulosDaBusca(base, termos, opc.fetch));
    } catch (e) {
      console.warn('pesquisa: fandom busca falhou', e instanceof Error ? e.message : e);
    }
  }
  // Intercala: a melhor de cada busca primeiro.
  const ordem: string[] = [];
  for (let i = 0; i < 3; i++) for (const l of listas) if (l[i] && !ordem.includes(l[i]!)) ordem.push(l[i]!);
  const escolhidos = ordem.filter((t) => !estado.fandomLidos.has(`${wiki}:${t}`)).slice(0, 2);
  const lidas = await Promise.allSettled(escolhidos.map(async (titulo) => {
    if (!opc.orc.chamar('fandom')) return null;
    estado.fandomLidos.add(`${wiki}:${titulo}`);
    const j = await pegarJson(
      `${base}?action=parse&page=${encodeURIComponent(titulo)}&prop=wikitext&format=json&formatversion=2&redirects=1`,
      opc.fetch, TIMEOUT_MEDIAWIKI_MS,
    ) as { parse?: { wikitext?: unknown } };
    const w = j?.parse?.wikitext;
    const bruto = typeof w === 'string' ? w : typeof (w as { '*'?: unknown })?.['*'] === 'string' ? (w as { '*': string })['*'] : '';
    const texto = wikitextParaTexto(bruto).slice(0, MAX_CHARS_DOCUMENTO);
    if (!texto) return null;
    return { url: urlFandom(wiki, titulo), titulo: `${titulo} (Fandom)`, texto, origem: 'fandom', inteiro: true } as Documento;
  }));
  return lidas.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
}

/** Wikipedia (pt e en): busca e lê o texto simples da melhor página de cada idioma. */
export async function coletarWikipedia(ent: Entendimento, opc: OpcoesColeta, estado: EstadoColeta): Promise<Documento[]> {
  const alvo = ent.assunto ?? ent.consultas[0] ?? ent.pergunta_completa;
  const ingles = ent.assunto ?? ent.consultas.find((c) => /\b(the|of|how|what|where|who|history|guide)\b/i.test(c)) ?? alvo;
  const idiomas: [string, string][] = [['pt', alvo], ['en', ingles]];
  const lidas = await Promise.allSettled(idiomas.map(async ([lang, termos]) => {
    if (!opc.orc.chamar('wikipedia')) return null;
    const base = `https://${lang}.wikipedia.org/w/api.php`;
    const titulos = await titulosDaBusca(base, termos.slice(0, 120), opc.fetch);
    const titulo = titulos.find((t) => !estado.wikipediaLidos.has(`${lang}:${t}`));
    if (!titulo || !opc.orc.chamar('wikipedia')) return null;
    estado.wikipediaLidos.add(`${lang}:${titulo}`);
    const j = await pegarJson(
      `${base}?action=query&prop=extracts&explaintext=1&exlimit=1&redirects=1&titles=${encodeURIComponent(titulo)}&format=json&formatversion=2`,
      opc.fetch, TIMEOUT_MEDIAWIKI_MS,
    ) as { query?: { pages?: { extract?: string }[] } };
    const texto = (j?.query?.pages?.[0]?.extract ?? '').trim().slice(0, MAX_CHARS_DOCUMENTO);
    if (!texto) return null;
    return {
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(titulo.replace(/ /g, '_'))}`,
      titulo: `${titulo} (Wikipedia)`, texto, origem: 'wikipedia', inteiro: true,
    } as Documento;
  }));
  return lidas.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
}

// ---------- Jina Reader ----------

const NAO_LER = /\.(pdf|png|jpe?g|gif|webp|mp4|zip)(\?|$)|youtube\.com|youtu\.be|facebook\.com|instagram\.com|tiktok\.com/i;

/** Lê a página inteira em texto (https://r.jina.ai/<url>). Falhou, devolve null. */
export async function jinaLer(url: string, opc: OpcoesColeta): Promise<string | null> {
  if (!opc.orc.chamar('jina')) return null;
  try {
    const r = await opc.fetch(`https://r.jina.ai/${url}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain' },
      signal: AbortSignal.timeout(TIMEOUT_JINA_MS),
    });
    if (!r.ok) return null;
    const texto = (await r.text()).trim();
    return texto.length >= 200 ? texto.slice(0, MAX_CHARS_DOCUMENTO) : null;
  } catch {
    return null;
  }
}

/** Troca por texto inteiro as 2 melhores páginas que vieram só com o trecho curto. */
async function completarComJina(docs: Documento[], opc: OpcoesColeta, estado: EstadoColeta): Promise<Documento[]> {
  const alvos = docs
    .filter((d) => d.origem === 'tavily' && !d.inteiro && !estado.jinaLidos.has(d.url) && !NAO_LER.test(d.url))
    .slice(0, 2);
  if (!alvos.length) return docs;
  const lidos = await Promise.all(alvos.map(async (d) => {
    estado.jinaLidos.add(d.url);
    return [d.url, await jinaLer(d.url, opc)] as const;
  }));
  const mapa = new Map(lidos.filter((x): x is readonly [string, string] => !!x[1]));
  return docs.map((d) => (mapa.has(d.url) ? { ...d, texto: mapa.get(d.url)!, origem: 'jina' as const, inteiro: true } : d));
}

// ---------- uma rodada ----------

const subdominioFandom = (url: string) => url.match(/^https?:\/\/([a-z0-9-]+)\.fandom\.com\//i)?.[1]?.toLowerCase();

/**
 * Uma rodada de coleta com as consultas dadas. Tavily, Fandom e Wikipedia partem juntos;
 * o Jina entra depois, só para o que veio sem a página inteira.
 * Devolve só o que é novo (endereço que ainda não tinha vindo).
 */
export async function coletarRodada(
  ent: Entendimento,
  consultas: string[],
  opc: OpcoesColeta,
  estado: EstadoColeta,
): Promise<{ docs: Documento[]; imagens: Imagem[]; consultasFeitas: string[] }> {
  const chave = opc.tavilyKey;
  const lista = chave ? consultas.slice(0, Math.max(0, opc.orc.consultasPossiveis())) : [];

  const tavilyPromessas = lista.map((q, i) =>
    tavilyBuscar(q, { imagens: !!opc.imagens && i === 0, recente: ent.recente, fetch: opc.fetch, chave: chave! }));
  const tavilyTodas = Promise.allSettled(tavilyPromessas);

  const usaFandom = ent.tipo === 'jogo';
  const fandomLogo = usaFandom && ent.wiki
    ? coletarFandom(ent.wiki, consultas, ent.assunto, opc, estado).catch(() => [] as Documento[])
    : null;
  const usaWikipedia = ['pessoa', 'lugar', 'ciencia', 'geral'].includes(ent.tipo);
  const wikipedia = usaWikipedia ? coletarWikipedia(ent, opc, estado).catch(() => [] as Documento[]) : null;

  const tavily = await tavilyTodas;
  let docs: Documento[] = [];
  const imagens: Imagem[] = [];
  let ok = 0;
  for (const r of tavily) {
    if (r.status !== 'fulfilled') {
      if (r.reason instanceof ChaveRecusada) throw r.reason;
      console.warn('pesquisa: tavily falhou', r.reason instanceof Error ? r.reason.message : r.reason);
      continue;
    }
    ok += 1;
    docs.push(...r.value.docs);
    for (const img of r.value.imagens) if (imagens.length < 4 && !imagens.some((x) => x.url === img.url)) imagens.push(img);
  }
  opc.orc.gastar(ok * CREDITOS_POR_CONSULTA);

  let fandom: Promise<Documento[]> | null = fandomLogo;
  if (!fandom && usaFandom) {
    // A wiki não veio no entendimento: pega do endereço que o Tavily achou.
    const achada = docs.map((d) => subdominioFandom(d.url)).find(Boolean);
    if (achada) fandom = coletarFandom(achada, consultas, ent.assunto, opc, estado).catch(() => [] as Documento[]);
  }
  docs.push(...(await (fandom ?? Promise.resolve([] as Documento[]))), ...(await (wikipedia ?? Promise.resolve([] as Documento[]))));

  // Só o que é novo.
  const novos: Documento[] = [];
  for (const d of docs) {
    if (estado.urls.has(d.url)) continue;
    estado.urls.add(d.url);
    novos.push(d);
  }
  docs = await completarComJina(novos, opc, estado);
  return { docs, imagens, consultasFeitas: lista };
}