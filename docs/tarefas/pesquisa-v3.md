# Ficha: pesquisa v3, profunda e verificada (v0.2.23)

Leia `CLAUDE.md` e `AGENTS.md` (Alfred) antes. Responda e comente em português do Brasil.

## Regras de sempre (não quebrar)
1. Toque só em `supabase/functions/ia_conversar/` (arquivos listados abaixo) e nos testes. Não mexa em `apps/`.
2. **Nunca grave nada no disco C:.** Tudo em D:.
3. **Não compile Rust, não rode o app, não mate processos.**
4. Arquivos em **UTF-8**.
5. **Custo zero.** Use só: Tavily (grátis, 1.000 créditos/mês), a API pública do MediaWiki (Fandom e Wikipedia, sem chave), o Jina Reader (`https://r.jina.ai/<url>`, sem chave, ~20 por minuto), Groq e Gemini grátis. Nenhum serviço pago e nenhuma chave nova.
6. Conversa sensível (`conversaEhSensivel`) nunca vai para a pesquisa, nem para Jina, Fandom ou Wikipedia. Isso não muda.
7. Sem deploy e sem release: o Claude faz isso na revisão. Deixe `docs/tarefas/revisar-pesquisa-v3.md` com dúvidas e pendências.

## Por que (diagnóstico do Claude, 2026-12-03)
- "Como fazer carne seca no jogo?" saiu com `route = 'inteligente'` e **sem busca nenhuma**. A correção anterior do Cursor (commit 13b2c44) ainda não estava no ar; o Claude a publicou hoje.
- Mesmo quando busca, o desenho atual é raso:
  - 1 a 2 consultas e 5 resultados com trechos curtos (`chunks_per_source: 3`);
  - nenhuma leitura da página inteira da wiki;
  - nenhuma checagem se a resposta cobre a pergunta;
  - nenhuma checagem se cada frase está nos trechos;
  - o modelo completa as lacunas de memória (inventou "Drying Rack no inventário, 24 h").
- O ChatGPT acertou porque leu a página da **Fandom** (Cabana de Caça I, 50 pontos de Sobrevivência, interagir com E) e notou a informação desatualizada.
- Meta: qualidade máxima, **mesmo que demore até ~60 s**. O limite da Edge Function é 150 s, então use teto de **90 s** com folga.

## O desenho novo (pipeline em 6 fases)
Arquivo novo `supabase/functions/ia_conversar/pesquisa/` com um módulo por fase. `busca.ts` vira só a fachada (`buscar`, `blocoTrechos`, `fontesDe`, `buscarSoImagens`, `lerResultados` continuam exportados com a mesma assinatura que o `index.ts` usa hoje).

### Fase 1 — Entender (`pesquisa/entender.ts`)
`entender(historico, pergunta)` chama o Groq `openai/gpt-oss-120b` em JSON e devolve:
```ts
interface Entendimento {
  pergunta_completa: string;   // "Como fazer carne seca no Medieval Dynasty?" (resolve "no jogo", "ele", "isso" pelo histórico)
  assunto: string | null;      // "Medieval Dynasty"
  tipo: 'jogo' | 'software' | 'produto' | 'noticia' | 'pessoa' | 'lugar' | 'ciencia' | 'geral';
  subperguntas: string[];      // 1 a 4. Ex.: ["onde se produz carne seca", "requisitos/desbloqueio", "como automatizar"]
  consultas: string[];         // 3 a 5, mistura pt e en, nome próprio entre aspas quando houver
  wiki?: string;               // subdomínio Fandom provável, ex.: "medieval-dynasty"
  recente: boolean;            // precisa de informação dos últimos meses (notícia, preço, patch)
}
```
- Se o JSON falhar, use o mínimo: `pergunta_completa = pergunta` e `consultas = [pergunta]`.
- Tipo `jogo` ou `software`: pelo menos uma consulta em inglês, com o nome do jogo ou software.

### Fase 2 — Coletar, em paralelo (`pesquisa/coletar.ts`)
1. **Tavily**, até 3 consultas em paralelo: `search_depth: 'advanced'`, `max_results: 6`, `include_raw_content: 'markdown'` (o texto da página inteira vem no mesmo custo) e `topic: 'news'` quando `recente`.
2. **Fandom**, quando `tipo` for `jogo` e houver `wiki` (ou o domínio `<x>.fandom.com` aparecer nos resultados do Tavily):
   - `https://<wiki>.fandom.com/api.php?action=query&list=search&srsearch=<termos>&format=json&srlimit=3`;
   - depois `action=parse&page=<título>&prop=wikitext&format=json` das 2 melhores páginas.
   - Converta o wikitext em texto simples com uma função pura `wikitextParaTexto` (tira `{{...}}`, `[[a|b]]`→`b`, tags, refs).
3. **Wikipedia** (pt e en), quando `tipo` for `pessoa`, `lugar`, `ciencia` ou `geral`: `action=query&list=search` e depois `prop=extracts&explaintext=1` da melhor página.
4. **Jina Reader:** só para as 2 melhores URLs que vieram sem `raw_content`. `GET https://r.jina.ai/<url>` com timeout de 15 s; se falhar, ignore.
- Todo `fetch` com `AbortSignal.timeout`: 20 s para o Tavily, 12 s para o MediaWiki e 15 s para o Jina. Falha de uma fonte nunca derruba as outras (`Promise.allSettled`).
- Envie no `User-Agent` só `JARVIS-pesquisa/1.0`, nada do dono.

### Fase 3 — Recortar e ranquear (`pesquisa/ranquear.ts`, funções puras)
- `partirEmPassagens(texto, url, titulo)`: blocos de ~800 caracteres com sobreposição de 150, quebrando em parágrafo quando possível.
- `pontuar(passagem, entendimento)`: BM25 simples sobre os termos das subperguntas, do assunto e do nome principal (sem acento, minúsculas). Bônus:
  - +30% para wiki oficial ou Fandom do assunto;
  - +15% para `steamcommunity.com` e `reddit.com` quando o tipo for `jogo`;
  - −50% se a passagem não citar o assunto nem o nome principal.
- `escolherPassagens(lista)`: as melhores até **24.000 caracteres** no total, no máximo 4 por URL, sem duplicatas (mesmo texto normalizado). Cada uma recebe um número `[1]`, `[2]`…

### Fase 4 — Conferir se basta (`pesquisa/suficiencia.ts`)
- O Groq (`gpt-oss-120b`, JSON) recebe as subperguntas e as passagens. Devolve, para cada subpergunta, `{ respondida: boolean, passagens: number[] }` e `faltando: string[]`, além de `novas_consultas` (até 2) quando faltar algo.
- Se faltar algo e ainda houver orçamento: **rodada 2**, que repete as fases 2 e 3 só com as novas consultas, junta tudo e confere de novo. **No máximo 3 rodadas.**

### Fase 5 — Escrever (`pesquisa/escrever.ts`)
Prompt (o Groq `gpt-oss-120b`; o Gemini só se o Groq bater o limite e a conversa não for sensível):
- Use **apenas** as passagens numeradas. Cada fato termina com a citação `[n]`.
- Estrutura: resposta direta na 1ª frase, depois passos e requisitos em lista, e depois "Observação" quando as fontes divergirem ou houver informação antiga, dizendo qual vale e por quê (data, versão).
- Subpergunta que ficou sem resposta: diga "Não achei nas fontes: …". Nunca complete de memória.
- Sem a seção "Recomendação" genérica, se não estiver nas fontes.

### Fase 6 — Verificar (`pesquisa/verificar.ts`)
- O Groq (modelo rápido, JSON) recebe a resposta e as passagens citadas e lista cada frase com `{ frase, apoiada: boolean }`.
- Frase não apoiada sai da resposta. Se mais de 30% das frases saírem, reescreva uma vez pela fase 5 com o aviso "estas frases não tinham apoio: …".
- As citações `[n]` viram as fontes da mensagem (`fontesDe`), na ordem de uso.

## Orçamento por pergunta (constantes no topo de `pesquisa/orcamento.ts`)
- `TETO_CREDITOS_TAVILY = 12` (até 3 rodadas × 2 consultas avançadas).
- Fandom, Wikipedia e Jina: sem custo, mas no máximo 6 chamadas de cada por pergunta.
- `TETO_MS = 90_000`. Ao passar de 70 s, pula as rodadas extras e a verificação, e escreve com o que tiver.
- Log no fim: `console.log('pesquisa', { rodadas, creditos, fontes, passagens, ms_por_fase, verificadas, removidas })`.

## Memória de pesquisas
- Só grava em `web_searches` a resposta que passou na fase 6 com todas as subperguntas respondidas.
- Grave também `entendimento.pergunta_completa` (vai em `question`) para o reaproveitamento comparar a pergunta já resolvida, não a curta.

## Testes (`pnpm.cmd test`; `busca.test.ts` novo ou `regras.test.ts`)
1. `wikitextParaTexto`: `[[Cabana de Caça|cabana]]` vira `cabana`; `{{Infobox ...}}` some; `<ref>…</ref>` some.
2. `partirEmPassagens`: nenhuma passagem passa de 950 caracteres; a sobreposição existe.
3. `pontuar`: a passagem com "Medieval Dynasty" e "carne seca" vence a que fala de carne seca em outro jogo.
4. `escolherPassagens`: respeita 24.000 caracteres e no máximo 4 por URL.
5. Rodadas: com mock de `fetch`, nunca passa de 3 rodadas nem de 12 créditos.
6. Fallback do `entender`: JSON inválido não quebra; usa a pergunta.
7. Verificação: frase sem apoio é removida (mock do `conversar`).
8. Conversa sensível: `buscar` não chama `fetch` nenhuma vez.
9. `index.ts` continua compilando com a fachada (typecheck).

## Ao terminar
- `pnpm.cmd test` passando.
- Commit curto em português, terminando com "Feito no Cursor".
- `docs/tarefas/revisar-pesquisa-v3.md` com o que ficou em dúvida.
- Não publique: o Claude revisa, publica e testa com as perguntas do Dyter, da carne seca e do Extração.
