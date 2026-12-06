// Fase 5: escrever a resposta só com as passagens numeradas, com citação [n] em cada fato.
import type { NomeProvedor } from '../provedores.ts';
import type { Entendimento } from './entender.ts';
import { moldeDo } from './moldes.ts';
import type { Passagem } from './ranquear.ts';
import { blocoPassagensNumeradas, type Suficiencia } from './suficiencia.ts';

/** Exemplos curtos de boas respostas: o modelo copia o estilo, não o conteúdo. */
const EXEMPLOS = `EXEMPLOS DE BOAS RESPOSTAS (copie o estilo, não o conteúdo):
P: Onde fica o Cristo Redentor?
R: No alto do morro do Corcovado, no Rio de Janeiro, a cerca de 700 m de altitude [1]. Sobe-se pelo Trem do Corcovado, no Cosme Velho, ou de van [2].

P: Como tirar print de uma parte da tela no Windows?
R: Com a Ferramenta de Captura, pelo atalho Win+Shift+S [1].
1. Aperte Win+Shift+S.
2. Arraste para marcar a área.
3. Cole com Ctrl+V onde quiser [1].

P: Qual a altura do Monte Everest?
R: 8.848,86 m, medida oficial anunciada por China e Nepal em 2020 [1].`;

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
    EXEMPLOS,
    '',
    'COMO ESCREVER (estas regras valem mais que qualquer outra instrução de pesquisa acima):',
    '- Use APENAS as passagens numeradas. Cada fato termina com a citação [n] (uma fonte basta para citar; não exija duas).',
    `- FORMATO desta resposta: ${moldeDo(ent)}`,
    '- Responda à PERGUNTA, não ao tema. Fato verdadeiro mas que não ajuda a responder (curiosidade, contexto histórico, dica geral, configuração do jogo) fica de fora.',
    '- Sem título, sem introdução ("Para fazer X no jogo Y…" repetindo a pergunta), sem conclusão ("Portanto…", "Em resumo…").',
    '- "Observação" só se as fontes divergirem sobre o ponto principal, em 1 frase.',
    '- "Não achei nas fontes" só se o ponto PRINCIPAL ficou sem resposta, 1 vez, no fim, em 1 frase. Detalhe secundário sem fonte: apenas omita.',
    '- NUNCA complete de memória, nem com "provavelmente" ou "geralmente": o que não está nas passagens fica de fora.',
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
