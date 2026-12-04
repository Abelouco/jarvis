// Seção 5 da ficha respostas-curtas: editor final. Encurta a resposta já conferida sem perder fato,
// número, nome ou citação [n]. Usa o Groq pequeno (rápido). Se houver qualquer dúvida, fica o original.
import type { conversar } from '../provedores.ts';
import { conversar as conversarPadrao } from '../provedores.ts';
import type { Entendimento } from './entender.ts';
import { citacoesDe } from './verificar.ts';

export const MODELO_EDITOR = 'openai/gpt-oss-20b';
/** Respostas com até isso de palavras nem passam pelo editor. */
export const PALAVRAS_SEM_EDITOR = 60;

const SISTEMA = `Você é editor. Encurte a resposta abaixo sem perder nenhum fato, número, nome ou citação [n].
- Corte repetição, introdução que repete a pergunta, conclusão, enfeite e adjetivos vazios.
- Mantenha o formato (lista/tabela) e a 1ª frase como resposta direta.
- Não acrescente nada. Não mude citações. Responda só com o texto final.`;

const contarPalavras = (t: string): number => t.split(/\s+/).filter(Boolean).length;

/**
 * Devolve o texto encurtado. Volta o original quando: o texto é curto (nem chama o modelo), o editor
 * falha ou vem vazio, perde alguma citação [n] que existia, ou fica mais longo.
 * `ent` fica reservado: o editor só precisa do texto (a 1ª frase já responde).
 */
export async function editar(
  texto: string,
  _ent: Pick<Entendimento, 'pergunta_completa'> | null,
  fn: typeof conversar = conversarPadrao,
): Promise<string> {
  if (contarPalavras(texto) <= PALAVRAS_SEM_EDITOR) return texto;
  const r = await fn('groq', [
    { role: 'system', content: SISTEMA },
    { role: 'user', content: texto },
  ], { temperatura: 0, maxTokens: 900, modelo: MODELO_EDITOR });
  if (!r.ok) return texto;
  const saida = r.texto.trim();
  if (!saida) return texto;
  const citacoesSaida = citacoesDe(saida);
  if (citacoesDe(texto).some((n) => !citacoesSaida.includes(n))) return texto;
  if (saida.length > texto.length) return texto;
  return saida;
}
