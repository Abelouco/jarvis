// Fases 1 a 4 da pesquisa: entender, coletar, recortar/ranquear e conferir se basta, em até
// 3 rodadas. A escrita e a verificação (fases 5 e 6) ficam em `redigir.ts`.
import type { conversar, MensagemIA } from '../provedores.ts';
import { conversar as conversarPadrao } from '../provedores.ts';
import { normalizar } from '../sensivel.ts';
import { coletarRodada, novoEstado, type Documento } from './coletar.ts';
import { entender, type Entendimento, type PesquisaAnterior } from './entender.ts';
import { nomePrincipalDaPergunta } from './nome.ts';
import {
  MAX_CHARS_PASSAGENS, MAX_CONSULTAS_RODADA_1, MAX_CONSULTAS_RODADA_EXTRA, MAX_RODADAS, Orcamento,
} from './orcamento.ts';
import { escolherPassagens, partirEmPassagens, ranquear, type Passagem } from './ranquear.ts';
import { conferirSuficiencia, type Suficiencia } from './suficiencia.ts';
import type { Imagem, Trecho } from './tipos.ts';

export interface OpcoesPesquisa {
  imagens?: boolean;
  conversar?: typeof conversar;
  fetch?: typeof fetch;
  tavilyKey?: string;
  orcamento?: Orcamento;
}

export interface ResultadoPesquisa {
  /** As passagens escolhidas, na ordem das citações: a de índice 0 é a [1]. */
  trechos: Trecho[];
  imagens: Imagem[];
  /** Créditos do Tavily gastos (0 quando reaproveitou). */
  creditos: number;
  consultas: string[];
  /** id da pesquisa anterior reaproveitada, se foi o caso. */
  reusada: string | null;
  /** ms do entendimento (Groq) e da coleta, ranqueamento e conferência. */
  tempos: { plano: number; busca: number };
  /** Os trechos finais não citam o nome próprio principal da pergunta. */
  fracos: boolean;
  entendimento: Entendimento | null;
  /** null: não conferiu (reaproveitou, acabou o tempo ou não havia passagens). */
  suficiencia: Suficiencia | null;
  rodadas: number;
  orc: Orcamento;
}

export type Carregar = (id: string) => Promise<{ trechos: Trecho[]; imagens: Imagem[] } | null>;

const dataSemAcento = (s: string) => normalizar(s).trim();

/** Trechos fracos: vazio, ou nenhum cita o nome próprio principal da pergunta. */
export function trechosFracos(pergunta: string, trechos: readonly Trecho[]): boolean {
  if (!trechos.length) return true;
  const nome = nomePrincipalDaPergunta(pergunta);
  if (!nome) return false;
  return !trechos.some((t) => normalizar(t.conteudo).includes(nome));
}

/** Corta a lista de trechos para caber no total que vai ao modelo. */
export function limitarTotal(lista: readonly Trecho[], maximo = MAX_CHARS_PASSAGENS): Trecho[] {
  const out: Trecho[] = [];
  let usado = 0;
  for (const t of lista) {
    if (usado + t.conteudo.length > maximo) continue;
    usado += t.conteudo.length;
    out.push(t);
  }
  return out;
}

const paraTrecho = (p: Passagem): Trecho => ({ titulo: p.titulo, url: p.url, conteudo: p.texto });

function semResposta(ent: Entendimento): Suficiencia {
  return {
    itens: ent.subperguntas.map((s) => ({ subpergunta: s, respondida: false, passagens: [] })),
    faltando: [...ent.subperguntas],
    novas_consultas: [],
    suficiente: false,
    conferida: true,
  };
}

/**
 * Pesquisa (ou reaproveita uma pesquisa anterior) e devolve as passagens numeradas.
 * Até 3 rodadas; a cada uma, se faltou resposta para alguma subpergunta, busca de novo só
 * com as consultas novas. Teto de 12 créditos do Tavily e 90 s por pergunta.
 */
export async function pesquisar(
  historico: MensagemIA[],
  anteriores: PesquisaAnterior[] = [],
  carregar?: Carregar,
  opcoes: OpcoesPesquisa = {},
): Promise<ResultadoPesquisa> {
  const orc = opcoes.orcamento ?? new Orcamento();
  const fnConversar = opcoes.conversar ?? conversarPadrao;
  const fnFetch = opcoes.fetch ?? fetch;
  const chave = opcoes.tavilyKey ?? (typeof Deno !== 'undefined' ? Deno.env.get('TAVILY_API_KEY') : undefined)
    ?? (opcoes.fetch ? 'test-key' : undefined);
  const querImagens = !!opcoes.imagens;
  const pergunta = historico.at(-1)?.content ?? '';

  const ent = await orc.medir('entender', () => entender(historico, anteriores, fnConversar));
  const msPlano = orc.fases.entender ?? 0;
  const vazio = (extra: Partial<ResultadoPesquisa> = {}): ResultadoPesquisa => ({
    trechos: [], imagens: [], creditos: 0, consultas: [], reusada: null, tempos: { plano: msPlano, busca: 0 },
    fracos: false, entendimento: ent, suficiencia: null, rodadas: 0, orc, ...extra,
  });
  // Pergunta sobre o próprio app: nem pesquisa.
  if (!ent.consultas.length) return vazio();

  if (ent.reusar !== null && carregar) {
    const anterior = anteriores[ent.reusar]!;
    const guardados = await orc.medir('reuso', () => carregar(anterior.id).catch(() => null));
    if (guardados?.trechos.length && !trechosFracos(ent.pergunta_completa, guardados.trechos)
      && (!querImagens || guardados.imagens.length > 0)) {
      const limitados = limitarTotal(guardados.trechos);
      return vazio({
        trechos: limitados,
        imagens: querImagens ? guardados.imagens : [],
        consultas: ent.consultas,
        reusada: anterior.id,
        tempos: { plano: msPlano, busca: orc.fases.reuso ?? 0 },
        fracos: trechosFracos(ent.pergunta_completa, limitados),
      });
    }
  }

  const estado = novoEstado();
  const docs: Documento[] = [];
  const imagens: Imagem[] = [];
  const consultasUsadas: string[] = [];
  const restantes = ent.consultas.slice(MAX_CONSULTAS_RODADA_1);
  let consultas = ent.consultas.slice(0, MAX_CONSULTAS_RODADA_1);
  let passagens: Passagem[] = [];
  let suf: Suficiencia | null = null;
  let rodadas = 0;

  while (rodadas < MAX_RODADAS) {
    rodadas += 1;
    const col = await orc.medir('coletar', () => coletarRodada(
      ent, consultas, { fetch: fnFetch, tavilyKey: chave, orc, imagens: querImagens && rodadas === 1 }, estado,
    ));
    docs.push(...col.docs);
    consultasUsadas.push(...col.consultasFeitas);
    for (const img of col.imagens) if (imagens.length < 4 && !imagens.some((x) => x.url === img.url)) imagens.push(img);

    await orc.medir('ranquear', async () => {
      const todas = docs.flatMap((d) => partirEmPassagens(d.texto, d.url, d.titulo));
      passagens = escolherPassagens(ranquear(todas, ent));
    });
    // A conferência antiga fala de outra numeração: só vale depois de conferir de novo.
    suf = null;

    if (orc.passouDeExtras() || orc.estourou()) break;
    suf = passagens.length
      ? await orc.medir('suficiencia', () => conferirSuficiencia(ent, passagens, consultasUsadas, fnConversar))
      : semResposta(ent);
    if (suf.suficiente || rodadas >= MAX_RODADAS || !orc.podeConsultar()) break;

    const feitas = new Set(consultasUsadas.map(dataSemAcento));
    let novas = suf.novas_consultas.filter((q) => !feitas.has(dataSemAcento(q)));
    if (!novas.length) novas = restantes.filter((q) => !feitas.has(dataSemAcento(q)));
    novas = novas.slice(0, MAX_CONSULTAS_RODADA_EXTRA);
    if (!novas.length) break;
    consultas = novas;
  }

  const trechos = passagens.map(paraTrecho);
  const f = orc.fases;
  return {
    trechos,
    imagens,
    creditos: orc.creditos,
    consultas: consultasUsadas,
    reusada: null,
    tempos: { plano: msPlano, busca: (f.coletar ?? 0) + (f.ranquear ?? 0) + (f.suficiencia ?? 0) },
    fracos: trechosFracos(ent.pergunta_completa, trechos),
    entendimento: ent,
    suficiencia: suf,
    rodadas,
    orc,
  };
}
