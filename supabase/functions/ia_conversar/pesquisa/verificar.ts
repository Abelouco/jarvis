// Fase 6: conferir cada frase da resposta contra as passagens citadas. Frase sem apoio sai.
import type { conversar, Fonte } from '../provedores.ts';
import { conversarGrande } from './llm.ts';
import { conversar as conversarPadrao } from '../provedores.ts';
import { MODELO_VERIFICADOR } from './orcamento.ts';
import type { Passagem } from './ranquear.ts';

/** Um pedaço da resposta: uma frase, uma linha de lista ou uma linha de tabela. */
export interface Unidade {
  texto: string;
  /** Prefixo da linha ("- ", "1. ") que volta junto na primeira frase. */
  prefixo: string;
  /** Linha em que esta frase está. */
  linha: number;
  /** Vai para a conferência? Título, bloco de código, "Não achei nas fontes" e frases curtas ficam fora. */
  conferir: boolean;
}

const SEPARA_FRASES = /(?<=[.!?](?:\s?\[\d{1,2}\])*)\s+(?=[A-ZÀ-ÝÇ0-9*"“(])/;

/** Divide a resposta em unidades, mantendo as quebras de linha. Não mexe em blocos de código. */
export function dividirFrases(texto: string): { unidades: Unidade[]; linhas: number } {
  const linhas = texto.split('\n');
  const unidades: Unidade[] = [];
  let emCodigo = false;
  linhas.forEach((linha, n) => {
    if (/^\s*```/.test(linha)) {
      emCodigo = !emCodigo;
      unidades.push({ texto: linha, prefixo: '', linha: n, conferir: false });
      return;
    }
    if (emCodigo || !linha.trim()) {
      unidades.push({ texto: linha, prefixo: '', linha: n, conferir: false });
      return;
    }
    const ehTabela = /^\s*\|/.test(linha);
    const m = linha.match(/^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/);
    const prefixo = m ? m[1]! : '';
    const resto = m ? m[2]! : linha;
    const partes = ehTabela ? [resto] : resto.split(SEPARA_FRASES);
    partes.forEach((p, i) => unidades.push({
      texto: p, prefixo: i === 0 ? prefixo : '', linha: n, conferir: deveConferir(p, ehTabela),
    }));
  });
  return { unidades, linhas: linhas.length };
}

function deveConferir(frase: string, ehTabela: boolean): boolean {
  const t = frase.trim();
  if (/^#{1,6}\s/.test(t)) return false;
  if (/^\|?[\s:|-]+\|?$/.test(t)) return false;
  if (/^(\*\*|__)?[^.!?]{1,60}:(\*\*|__)?$/.test(t)) return false; // "Observação:" e rótulos
  if (/^(\*\*|_)*não achei nas fontes/i.test(t)) return false;
  const limpo = t.replace(/\[\d{1,2}\]/g, '').replace(/[*_`>|-]/g, '').trim();
  if (!ehTabela && limpo.length < 15) return false;
  return limpo.length > 0;
}

/** Remonta o texto sem as unidades dadas (índices em `unidades`). Linhas que ficam vazias somem. */
export function remontar(unidades: readonly Unidade[], remover: ReadonlySet<number>): string {
  const porLinha = new Map<number, { prefixo: string; partes: string[] }>();
  unidades.forEach((u, i) => {
    const l = porLinha.get(u.linha) ?? { prefixo: '', partes: [] };
    if (u.prefixo) l.prefixo = u.prefixo;
    if (!remover.has(i)) l.partes.push(u.texto);
    porLinha.set(u.linha, l);
  });
  const saida: string[] = [];
  for (const [, l] of [...porLinha.entries()].sort((a, b) => a[0] - b[0])) {
    if (!l.partes.length) continue; // todas as frases da linha saíram
    const conteudo = l.partes.join(' ');
    saida.push(conteudo.trim() === '' ? conteudo : `${l.prefixo}${conteudo}`);
  }
  return saida.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Números das passagens citadas, na ordem em que aparecem. */
export function citacoesDe(texto: string): number[] {
  const fixo = texto.replace(/[【［]\s*(\d{1,2})\s*[】］]/g, '[$1]');
  const vistos: number[] = [];
  for (const m of fixo.matchAll(/\[(\d{1,2})\]/g)) {
    const n = Number(m[1]);
    if (!vistos.includes(n)) vistos.push(n);
  }
  return vistos;
}

export interface Verificacao {
  texto: string;
  /** Quantas frases foram conferidas. */
  total: number;
  removidas: number;
  /** As frases que saíram (para o aviso da reescrita). */
  naoApoiadas: string[];
  /** False quando a conferência falhou: o texto sai como estava. */
  conferida: boolean;
}

/**
 * Lista de {i, apoiada, relevante} do modelo -> índices de unidades para tirar. Sai a frase sem apoio
 * e a que não é relevante (`relevante: false`), exceto a 1ª frase, que nunca sai por relevância.
 * Formato antigo (sem `relevante`) continua valendo: só conta `apoiada`. Quem o modelo não citou fica.
 */
export function lerVeredito(bruto: unknown, conferiveis: readonly number[]): Set<number> | null {
  if (!bruto || typeof bruto !== 'object') return null;
  const lista = (bruto as { frases?: unknown }).frases;
  if (!Array.isArray(lista)) return null;
  const sem = new Set<number>();
  for (const item of lista) {
    const it = item as { i?: unknown; apoiada?: unknown; relevante?: unknown };
    const k = Number(it?.i);
    if (!Number.isInteger(k) || k < 1 || k > conferiveis.length) continue;
    if (it.apoiada === false) sem.add(conferiveis[k - 1]!);
    else if (it.relevante === false && k !== 1) sem.add(conferiveis[k - 1]!);
  }
  return sem;
}

/**
 * O Groq (modelo rápido, JSON) recebe a resposta quebrada em frases numeradas e as passagens
 * citadas, e diz quais frases têm apoio. As sem apoio são removidas.
 */
export async function verificar(
  resposta: string,
  passagens: readonly Passagem[],
  fnConversar: typeof conversar = conversarPadrao,
  pergunta = '',
): Promise<Verificacao> {
  const { unidades } = dividirFrases(resposta);
  const conferiveis = unidades.map((u, i) => (u.conferir ? i : -1)).filter((i) => i >= 0);
  if (!conferiveis.length) return { texto: resposta, total: 0, removidas: 0, naoApoiadas: [], conferida: true };

  const citadas = citacoesDe(resposta);
  const usadas = (citadas.length
    ? passagens.filter((p) => citadas.includes(p.n ?? 0))
    : passagens.slice(0, 10));
  const blocoPassagens = (usadas.length ? usadas : passagens.slice(0, 10))
    .map((p) => `[${p.n}] ${p.titulo}\n${p.texto}`).join('\n\n');
  const blocoFrases = conferiveis.map((ui, k) => `${k + 1}. ${unidades[ui]!.texto.trim()}`).join('\n');

  const r = await conversarGrande(fnConversar, [
    {
      role: 'system',
      content: [
        'Você confere se cada frase de uma resposta está APOIADA pelas passagens citadas.',
        'Apoiada = a passagem diz isso (pode estar com outras palavras ou traduzido). Número, nome de item, local ou requisito que não está nas passagens = NÃO apoiada.',
        'Relevante = ajuda a responder a PERGUNTA (não só o tema). Curiosidade, dica geral ou contexto que o dono não pediu = NÃO relevante.',
        'Responda SOMENTE JSON: {"frases": [{"i": 1, "frase": "início da frase", "apoiada": true, "relevante": true}, ...]}, uma entrada para cada frase numerada.',
      ].join('\n'),
    },
    { role: 'user', content: `PERGUNTA COMPLETA: ${pergunta}\n\nPASSAGENS:\n${blocoPassagens}\n\nFRASES:\n${blocoFrases}` },
  ], { json: true, temperatura: 0, maxTokens: 1200, modelo: MODELO_VERIFICADOR });
  if (r.ok) {
    try {
      const sem = lerVeredito(JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, '')), conferiveis);
      if (sem) {
        return {
          texto: remontar(unidades, sem),
          total: conferiveis.length,
          removidas: sem.size,
          naoApoiadas: [...sem].map((i) => unidades[i]!.texto.trim()),
          conferida: true,
        };
      }
    } catch {
      /* sem conferência */
    }
  }
  return { texto: resposta, total: conferiveis.length, removidas: 0, naoApoiadas: [], conferida: false };
}

/**
 * As citações [n] viram as fontes da mensagem, na ordem de uso. Várias passagens da mesma página
 * viram uma fonte só; as citações são renumeradas para bater com a lista (1, 2, 3...).
 * Sem nenhuma citação válida, mostra as fontes de todas as passagens.
 */
export function citarFontes(original: string, passagens: readonly Passagem[]): { texto: string; fontes: Fonte[] } {
  const texto = original.replace(/[【［]\s*(\d{1,2})\s*[】］]/g, '[$1]');
  const porNumero = new Map(passagens.map((p, i) => [p.n ?? i + 1, p]));
  const fontes: Fonte[] = [];
  const indicePorUrl = new Map<string, number>();
  const fonteDe = (p: Passagem): number => {
    const i = indicePorUrl.get(p.url);
    if (i) return i;
    let host = p.url;
    try {
      host = new URL(p.url).hostname;
    } catch {
      /* usa o endereço */
    }
    fontes.push({ titulo: (p.titulo || host).slice(0, 120), url: p.url });
    indicePorUrl.set(p.url, fontes.length);
    return fontes.length;
  };
  const novo = texto.replace(/(?:[ ]?\[\d{1,2}\])+/g, (grupo) => {
    const indices: number[] = [];
    for (const m of grupo.matchAll(/\[(\d{1,2})\]/g)) {
      const p = porNumero.get(Number(m[1]));
      if (!p) continue;
      const k = fonteDe(p);
      if (!indices.includes(k)) indices.push(k);
    }
    if (!indices.length) return '';
    return (grupo.startsWith(' ') ? ' ' : '') + indices.map((k) => `[${k}]`).join('');
  });
  if (!fontes.length) {
    for (const p of passagens) {
      if (fontes.length >= 8) break;
      fonteDe(p);
    }
  }
  return { texto: novo, fontes: fontes.slice(0, 12) };
}
