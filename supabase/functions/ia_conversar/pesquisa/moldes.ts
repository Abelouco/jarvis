// Moldes de resposta por formato (seção 2 da ficha respostas-curtas). Cada molde diz a ordem
// das frases e o limite de palavras. O `detalhe` do dono dobra os limites e libera uma seção extra.
import type { Entendimento, Formato } from './entender.ts';

export const MOLDES: Record<Formato, string> = {
  local: `1ª frase: onde fica (região, ponto de referência, direção a partir de um lugar conhecido). Depois, no máximo 2 linhas: como chegar ou o que precisa estar ativo (missão, hora do dia). Até 70 palavras.`,
  passos: `1ª frase: onde/com o quê se faz. Depois lista numerada de no máximo 5 passos curtos (verbo no início). Se houver requisito (desbloqueio, nível, ferramenta), uma linha 'Requisitos:' antes da lista. Até 120 palavras.`,
  melhor: `1ª frase: a resposta (o melhor é X). Depois 2 ou 3 motivos curtos em lista, cada um com o dado que comprova (número, comparação). Até 90 palavras.`,
  comparacao: `1ª frase: qual vence e em quê. Depois uma tabela de no máximo 4 linhas e 3 colunas. Até 120 palavras.`,
  fato: `1 ou 2 frases com a resposta e o dado principal. Até 50 palavras.`,
  explicacao: `1ª frase: a resposta em linguagem simples. Depois até 3 tópicos curtos. Até 120 palavras.`,
};

const NOTA_DETALHE = ' DETALHE PEDIDO pelo dono: os limites de palavras acima dobram e uma seção extra é permitida.';

/** O molde que vale para esta pergunta (com a nota de detalhe quando o dono pediu). */
export function moldeDo(ent: Pick<Entendimento, 'formato' | 'detalhe'>): string {
  return `${MOLDES[ent.formato]}${ent.detalhe ? NOTA_DETALHE : ''}`;
}
