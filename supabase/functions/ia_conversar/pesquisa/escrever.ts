// Fase 5: escrever a resposta só com as passagens numeradas, com citação [n] em cada fato.
import type { NomeProvedor } from '../provedores.ts';
import type { Entendimento } from './entender.ts';
import type { Passagem } from './ranquear.ts';
import { blocoPassagensNumeradas, type Suficiencia } from './suficiencia.ts';

export interface Escrito {
  provedor: NomeProvedor;
  texto: string;
  modelo: string;
}

/**
 * Quem de fato chama a IA (Groq `gpt-oss-120b`; o Gemini só se o Groq bater o limite e a
 * conversa não for sensível). Recebe o bloco que entra no fim do prompt de sistema.
 */
export type Escritor = (blocoSistema: string) => Promise<Escrito | null>;

/** O bloco de pesquisa que vai no prompt de sistema: passagens, subperguntas e as regras. */
export function blocoEscrita(
  ent: Entendimento, passagens: readonly Passagem[], suf: Suficiencia | null, aviso?: string,
): string {
  const subs = ent.subperguntas.map((s, i) => {
    const item = suf?.conferida ? suf.itens[i] : undefined;
    const estado = !item ? '' : item.respondida ? ` (responde: ${item.passagens.map((n) => `[${n}]`).join('')})` : ' (SEM RESPOSTA NAS FONTES)';
    return `${i + 1}. ${s}${estado}`;
  });
  return [
    'PASSAGENS DE PÁGINAS DA WEB (numeradas; é a ÚNICA fonte permitida para os fatos):',
    blocoPassagensNumeradas(passagens),
    '',
    `PERGUNTA COMPLETA: ${ent.pergunta_completa}`,
    `SUBPERGUNTAS:\n${subs.join('\n')}`,
    '',
    'COMO ESCREVER (estas regras valem mais que qualquer outra instrução de pesquisa acima):',
    '- Use APENAS as passagens numeradas. Cada fato termina com a citação [n] (uma fonte basta para citar; não exija duas).',
    '- Estrutura: a resposta direta na primeira frase; depois passos e requisitos em lista; depois uma seção "Observação" só quando as fontes divergirem ou houver informação antiga, dizendo qual vale e por quê (data, versão).',
    '- Subpergunta sem resposta nas passagens: escreva "Não achei nas fontes: …" com o que faltou. NUNCA complete de memória, nem com "provavelmente" ou "geralmente".',
    '- Nomes de itens, menus e valores exatamente como aparecem nas passagens (o nome em inglês entre parênteses quando o jogo for em inglês).',
    '- Não escreva a seção "Recomendação" nem "Próximos passos" genéricos; só se isso estiver nas passagens.',
    '- Não escreva lista de links nem seção de fontes: o app mostra as fontes embaixo.',
    '- Citações só no formato [n] (nunca 【n†...】). Listas e tabelas numeradas em sequência (1, 2, 3...), sem pular números.',
    ...(aviso ? ['', `ATENÇÃO: ${aviso}`] : []),
  ].join('\n');
}

export async function escrever(
  ent: Entendimento, passagens: readonly Passagem[], suf: Suficiencia | null, escritor: Escritor, aviso?: string,
): Promise<Escrito | null> {
  const r = await escritor(blocoEscrita(ent, passagens, suf, aviso));
  return r ? { ...r, texto: normalizarCitacoes(r.texto) } : null;
}

/** O gpt-oss às vezes cita no formato interno dele (`【8†L1-L4】`); vira `[8]`. */
export function normalizarCitacoes(texto: string): string {
  return texto.replace(/[【［]\s*(\d{1,3})(?:\s*†[^】］]*)?\s*[】］]/g, '[$1]');
}
