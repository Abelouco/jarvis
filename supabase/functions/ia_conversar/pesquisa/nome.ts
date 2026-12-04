// Nome próprio principal da pergunta (sem acento, minúsculas). Movido de busca.ts.
import { normalizar } from '../sensivel.ts';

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
