// Fase 3: recortar as páginas em passagens, pontuar (BM25 simples) e escolher as melhores.
// Funções puras: sem rede, sem IA.
import { normalizar } from '../sensivel.ts';
import {
  MAX_CHARS_PASSAGENS, MAX_PASSAGENS_POR_URL, SOBREPOSICAO_PASSAGEM, TAMANHO_PASSAGEM,
} from './orcamento.ts';
import { nomePrincipalDaPergunta } from './nome.ts';
import type { Entendimento } from './entender.ts';

export interface Passagem {
  url: string;
  titulo: string;
  texto: string;
  /** Posição da passagem dentro da página. */
  pos: number;
  /** Número usado na citação, [1], [2]... Só existe depois de `escolherPassagens`. */
  n?: number;
}

export interface PassagemPontuada extends Passagem {
  pontos: number;
}

const PARADAS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'para', 'pra', 'por',
  'com', 'sem', 'que', 'se', 'e', 'ou', 'ao', 'aos', 'como', 'qual', 'quais', 'onde', 'quando', 'quem', 'ser', 'sao', 'foi',
  'the', 'of', 'to', 'in', 'on', 'and', 'or', 'is', 'are', 'for', 'how', 'what', 'where', 'which', 'do', 'does', 'can', 'a',
  'an', 'it', 'its', 'be', 'by', 'at', 'with', 'this', 'that', 'jogo', 'game',
]);

/** Palavras sem acento, minúsculas, sem as de enchimento. */
export function termos(texto: string): string[] {
  return normalizar(texto).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !PARADAS.has(t));
}

/** Tira espaços sobrando; mantém as quebras de parágrafo. */
function limparTexto(texto: string): string {
  return texto
    .replace(/\r/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Onde cortar perto de `fim`: parágrafo, linha, frase, espaço (nessa ordem), sem passar de `minimo`. */
function pontoDeCorte(texto: string, inicio: number, fim: number): number {
  const minimo = inicio + Math.floor((fim - inicio) / 2);
  const janela = texto.slice(minimo, fim);
  for (const sep of ['\n\n', '\n', '. ', '; ', ', ', ' ']) {
    const i = janela.lastIndexOf(sep);
    if (i >= 0) return minimo + i + sep.length;
  }
  return fim;
}

/**
 * Blocos de ~800 caracteres com 150 de sobreposição, cortando em parágrafo quando dá.
 * Nenhuma passagem passa de 800 caracteres.
 */
export function partirEmPassagens(texto: string, url: string, titulo: string): Passagem[] {
  const t = limparTexto(texto);
  const out: Passagem[] = [];
  if (!t) return out;
  let inicio = 0;
  while (inicio < t.length) {
    let fim = Math.min(t.length, inicio + TAMANHO_PASSAGEM);
    if (fim < t.length) fim = pontoDeCorte(t, inicio, fim);
    const pedaco = t.slice(inicio, fim).trim();
    if (pedaco.length >= 20 || (!out.length && pedaco)) out.push({ url, titulo, texto: pedaco, pos: out.length });
    if (fim >= t.length) break;
    let proximo = fim - SOBREPOSICAO_PASSAGEM;
    // Começa numa palavra inteira.
    const espaco = t.indexOf(' ', proximo);
    if (espaco >= 0 && espaco < fim) proximo = espaco + 1;
    inicio = proximo > inicio ? proximo : fim;
  }
  return out;
}

/** Estatísticas do conjunto de passagens (para o IDF e o tamanho médio do BM25). */
export interface Corpus {
  n: number;
  mediaTam: number;
  df: Map<string, number>;
}

export function criarCorpus(passagens: readonly Passagem[]): Corpus {
  const df = new Map<string, number>();
  let soma = 0;
  for (const p of passagens) {
    const ts = termos(p.texto);
    soma += ts.length;
    for (const t of new Set(ts)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  return { n: passagens.length, mediaTam: passagens.length ? Math.max(1, soma / passagens.length) : 1, df };
}

const K1 = 1.2;
const B = 0.75;

function hostDe(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

const semSeparador = (s: string) => normalizar(s).replace(/[^a-z0-9]+/g, '');

/** Wiki oficial ou Fandom do assunto. */
export function ehWikiDoAssunto(url: string, ent: Pick<Entendimento, 'assunto' | 'wiki'>): boolean {
  const host = hostDe(url);
  if (!host) return false;
  if (ent.wiki && host === `${ent.wiki}.fandom.com`) return true;
  const slug = ent.assunto ? semSeparador(ent.assunto) : '';
  if (!slug) return false;
  if (host.endsWith('fandom.com') || host.endsWith('wiki.gg') || host.includes('wiki')) {
    return semSeparador(host).includes(slug);
  }
  return false;
}

/** Os termos da consulta com peso: assunto e nome principal valem mais que as subperguntas. */
function termosDaConsulta(ent: Entendimento): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const sp of ent.subperguntas) for (const t of termos(sp)) mapa.set(t, Math.max(mapa.get(t) ?? 0, 1));
  for (const t of termos(ent.pergunta_completa)) mapa.set(t, Math.max(mapa.get(t) ?? 0, 0.8));
  if (ent.assunto) for (const t of termos(ent.assunto)) mapa.set(t, Math.max(mapa.get(t) ?? 0, 1.5));
  const nome = nomePrincipalDaPergunta(ent.pergunta_completa);
  if (nome) for (const t of termos(nome)) mapa.set(t, Math.max(mapa.get(t) ?? 0, 1.5));
  return mapa;
}

/**
 * Pontos de uma passagem: BM25 sobre os termos das subperguntas, do assunto e do nome principal,
 * com bônus (+30% wiki do assunto, +15% Steam/Reddit em jogo) e corte (−50% sem citar o assunto).
 * Sem `corpus`, o IDF vale 1 para todos os termos.
 */
export function pontuar(p: Passagem, ent: Entendimento, corpus?: Corpus): number {
  const consulta = termosDaConsulta(ent);
  const ts = termos(p.texto);
  const tam = Math.max(1, ts.length);
  const freq = new Map<string, number>();
  for (const t of ts) freq.set(t, (freq.get(t) ?? 0) + 1);
  const media = corpus?.mediaTam ?? 150;
  let pontos = 0;
  for (const [t, peso] of consulta) {
    const f = freq.get(t) ?? 0;
    if (!f) continue;
    const idf = corpus && corpus.n > 0
      ? Math.log(1 + (corpus.n - (corpus.df.get(t) ?? 0) + 0.5) / ((corpus.df.get(t) ?? 0) + 0.5))
      : 1;
    pontos += peso * idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + B * (tam / media))));
  }
  if (pontos <= 0) return 0;

  const host = hostDe(p.url);
  if (ehWikiDoAssunto(p.url, ent)) pontos *= 1.3;
  if (ent.tipo === 'jogo' && (host.endsWith('steamcommunity.com') || host.endsWith('reddit.com'))) pontos *= 1.15;

  // Cita o assunto ou o nome principal? O endereço e o título contam (página de wiki do jogo não repete o nome).
  const nome = nomePrincipalDaPergunta(ent.pergunta_completa);
  const alvos = [ent.assunto, nome].filter((x): x is string => !!x).map((x) => normalizar(x).trim()).filter(Boolean);
  if (alvos.length) {
    const lugar = normalizar(`${host.replace(/[-.]/g, ' ')} ${p.titulo} ${p.texto}`);
    if (!alvos.some((a) => lugar.includes(a))) pontos *= 0.5;
  }
  return pontos;
}

/** Pontua todas as passagens (com o IDF do conjunto) e devolve da melhor para a pior. */
export function ranquear(passagens: readonly Passagem[], ent: Entendimento): PassagemPontuada[] {
  const corpus = criarCorpus(passagens);
  return passagens
    .map((p) => ({ ...p, pontos: pontuar(p, ent, corpus) }))
    .sort((a, b) => b.pontos - a.pontos);
}

const chaveTexto = (t: string) => normalizar(t).replace(/\s+/g, ' ').trim();

/**
 * As melhores passagens até 24.000 caracteres no total, no máximo 4 por endereço, sem repetir
 * texto. Cada uma recebe o número da citação ([1], [2]...), na ordem da escolha.
 */
export function escolherPassagens(
  lista: readonly PassagemPontuada[],
  opcoes: { maxChars?: number; maxPorUrl?: number } = {},
): Passagem[] {
  const maxChars = opcoes.maxChars ?? MAX_CHARS_PASSAGENS;
  const maxPorUrl = opcoes.maxPorUrl ?? MAX_PASSAGENS_POR_URL;
  const ordenadas = [...lista].sort((a, b) => b.pontos - a.pontos);
  const comPontos = ordenadas.filter((p) => p.pontos > 0);
  // Se nada pontuou, ainda manda as primeiras: melhor que ficar sem fonte nenhuma.
  const candidatas = comPontos.length ? comPontos : ordenadas.slice(0, 8);
  const vistos = new Set<string>();
  const porUrl = new Map<string, number>();
  const out: Passagem[] = [];
  let total = 0;
  for (const p of candidatas) {
    const chave = chaveTexto(p.texto);
    if (!chave || vistos.has(chave)) continue;
    if ((porUrl.get(p.url) ?? 0) >= maxPorUrl) continue;
    if (total + p.texto.length > maxChars) continue;
    vistos.add(chave);
    porUrl.set(p.url, (porUrl.get(p.url) ?? 0) + 1);
    total += p.texto.length;
    out.push({ url: p.url, titulo: p.titulo, texto: p.texto, pos: p.pos, n: out.length + 1 });
  }
  return out;
}
