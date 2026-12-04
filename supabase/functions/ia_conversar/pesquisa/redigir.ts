// Fases 5 e 6 juntas: escreve com as passagens, confere cada frase e, se muita coisa saiu,
// reescreve uma vez. No fim, as citações viram as fontes da mensagem.
import type { conversar, Fonte, NomeProvedor } from '../provedores.ts';
import { conversar as conversarPadrao } from '../provedores.ts';
import type { Entendimento } from './entender.ts';
import { entendimentoMinimo } from './entender.ts';
import { LIMITE_FRASES_REMOVIDAS, Orcamento } from './orcamento.ts';
import type { Passagem } from './ranquear.ts';
import { escrever, type Escritor } from './escrever.ts';
import type { Suficiencia } from './suficiencia.ts';
import type { Trecho } from './tipos.ts';
import { citacoesDe, citarFontes, verificar, type Verificacao } from './verificar.ts';
import { editar } from './editor.ts';

export interface EntradaRedigir {
  trechos: readonly Trecho[];
  entendimento: Entendimento | null;
  /** A pergunta do dono, caso o entendimento não exista. */
  pergunta: string;
  suficiencia: Suficiencia | null;
  escritor: Escritor;
  orc?: Orcamento;
  conversar?: typeof conversar;
  /** Pesquisa reaproveitada ou com créditos já contados: o log mostra isso. */
  rodadas?: number;
  creditos?: number;
}

export interface RespostaFinal {
  provedor: NomeProvedor;
  modelo: string;
  /** Texto com as citações renumeradas para a lista de fontes. */
  texto: string;
  /** O mesmo texto antes de renumerar (citações = números das passagens). */
  comCitacoes: string;
  fontes: Fonte[];
  /** A conferência frase a frase rodou e passou. */
  verificada: boolean;
  removidas: number;
  conferidas: number;
  /** Pode ir para a memória de pesquisas: verificada, todas as subperguntas respondidas e citando fonte. */
  podeGuardar: boolean;
}

/** Passagens numeradas a partir dos trechos (o de índice 0 é o [1]). */
export function passagensDe(trechos: readonly Trecho[]): Passagem[] {
  return trechos.map((t, i) => ({ url: t.url, titulo: t.titulo, texto: t.conteudo, pos: i, n: i + 1 }));
}

export function avisoDeReescrita(naoApoiadas: readonly string[]): string {
  return `a versão anterior tinha frases sem apoio nas passagens. Estas frases NÃO podem aparecer (nem parecidas): ${
    naoApoiadas.slice(0, 12).map((f) => `"${f.slice(0, 160)}"`).join('; ')
  }. Escreva só o que as passagens dizem e, no que faltar, "Não achei nas fontes: …".`;
}

/** Escreve (fase 5) e verifica (fase 6). Devolve null quando nenhum provedor escreveu. */
export async function redigir(e: EntradaRedigir): Promise<RespostaFinal | null> {
  const orc = e.orc ?? new Orcamento();
  const fn = e.conversar ?? conversarPadrao;
  const ent = e.entendimento ?? entendimentoMinimo(e.pergunta);
  const passagens = passagensDe(e.trechos);

  let escrito = await orc.medir('escrever', () => escrever(ent, passagens, e.suficiencia, e.escritor));
  if (!escrito) return null;

  let verif: Verificacao | null = null;
  if (!orc.passouDeExtras() && !orc.estourou()) {
    verif = await orc.medir('verificar', () => verificar(escrito!.texto, passagens, fn, ent.pergunta_completa));
    if (verif.conferida && verif.total > 0 && verif.removidas / verif.total > LIMITE_FRASES_REMOVIDAS
      && !orc.passouDeExtras() && !orc.estourou()) {
      // Muita frase sem apoio: reescreve uma vez, avisando quais eram, e confere de novo.
      const segundo = await orc.medir('escrever', () =>
        escrever(ent, passagens, e.suficiencia, e.escritor, avisoDeReescrita(verif!.naoApoiadas)));
      if (segundo) {
        const v2 = await orc.medir('verificar', () => verificar(segundo.texto, passagens, fn, ent.pergunta_completa));
        escrito = segundo;
        verif = v2;
      }
    }
  }

  let texto = escrito.texto;
  let verificada = false;
  if (verif?.conferida) {
    // Se a conferência tirou tudo, fica o texto escrito (sem selo de verificado).
    if (verif.texto.trim().length >= 10) {
      texto = verif.texto;
      verificada = true;
    }
  }
  // Editor final (depois da verificação, antes das fontes): encurta sem perder fato nem citação.
  if (!orc.estourou()) texto = await orc.medir('editar', () => editar(texto, ent, fn));

  const { texto: comFontes, fontes } = citarFontes(texto, passagens);
  const citou = citacoesDe(texto).some((n) => n >= 1 && n <= passagens.length);
  const suf = e.suficiencia;
  const podeGuardar = verificada && !!suf && suf.conferida && suf.suficiente && citou;

  console.log('pesquisa', {
    rodadas: e.rodadas ?? 0,
    creditos: e.creditos ?? orc.creditos,
    fontes: new Set(passagens.map((p) => p.url)).size,
    passagens: passagens.length,
    ms_por_fase: orc.fases,
    verificadas: verif?.total ?? 0,
    removidas: verif?.removidas ?? 0,
  });

  return {
    provedor: escrito.provedor,
    modelo: escrito.modelo,
    texto: comFontes,
    comCitacoes: texto,
    fontes,
    verificada,
    removidas: verif?.removidas ?? 0,
    conferidas: verif?.total ?? 0,
    podeGuardar,
  };
}
