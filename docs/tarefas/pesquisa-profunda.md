# Ficha: pesquisa que não falha nem inventa (v0.2.23)

Leia `CLAUDE.md` antes. Responda e comente em português do Brasil.

## Regras de sempre (não quebrar)
1. Não mexa em `apps/mobile`.
2. **Nunca grave nada no disco C:**, nem cache, temp ou download. Tudo vai para D:.
3. **Não compile Rust e não rode o app**: nada de `cargo`, `pnpm desktop` ou `tauri`. **Não mate processos.**
4. Salve os arquivos em **UTF-8**.
5. Custo zero: só Tavily grátis (1.000 créditos/mês), Groq e Gemini grátis. Nada pago.
6. Repositório público: nenhum segredo ou valor real em teste.

## O que aconteceu (diagnóstico do Claude, 2026-12-02)
Conversa: "melhor forma de subir Extração no Medieval Dynasty" (pesquisou), depois "melhor forma de ganhar dinheiro no Medieval Dynasty" (pesquisou), depois "Qual a localização exata do NPC Dyter?".
- As 3 mensagens sobre o Dyter saíram com `route = 'inteligente'` e **nenhuma busca foi feita** (nada em `web_searches`, nenhum log `tempo`).
- **Causa 1:** `index.ts` (~linha 286) marca a conversa inteira como sensível se *qualquer* mensagem do histórico, inclusive as do **assistente**, bater em `avaliarSensibilidade`. A resposta sobre "ganhar dinheiro" no jogo trouxe palavras como lucro/saldo/investimento, e o filtro `FINANCAS` trocou `pesquisa` por `inteligente`. Conversa sensível nunca pesquisa.
- **Causa 2:** sem trechos, o modelo respondeu de memória e inventou ("aldeia de Håkon / Kyrkjebygda").
- **Causa 3:** a regra do prompt do chat (`index.ts` ~linha 59, "Se um pedido de ação chegou até você... diga que não consegui entender") disparou numa pergunta factual.
- A pergunta "localização do NPC Dyter" sozinha não diz o jogo: as consultas precisam herdar "Medieval Dynasty" do contexto.

## 1. Sensibilidade só pelo que o dono escreveu
Arquivo `supabase/functions/ia_conversar/index.ts`.
- `conversaSensivel` passa a olhar só as mensagens com `role = 'user'` (mais a coluna `sensitive` já gravada). Texto do assistente não conta.
- Exceção: mensagem do assistente com `sensitive = true` gravado continua contando (resultado de e-mail, finanças etc.).
- Crie e exporte a função pura `conversaEhSensivel(atual, historico)` para testar.

## 2. Pergunta factual nunca vira "não consegui entender"
- Em `index.ts`, a frase da linha ~59 só vale quando houver verbo de ação (criar, apagar, mandar, marcar...). Reescreva-a deixando explícito: "Pergunta de fato (onde, quem, qual, quando, como) nunca é pedido de ação: responda ou pesquise."
- Se a rota final for `inteligente` ou `rapido` e a pergunta casar com `FATO_DO_MUNDO`/`NOME_PROPRIO` de `rota.ts`, e a conversa **não** for sensível pelo item 1, troque para `pesquisa`.

## 3. Consultas com o contexto certo
Arquivo `busca.ts`, função `planejar`.
- O prompt do planejador deve: "Se a pergunta depende do assunto anterior (jogo, série, produto, lugar), inclua o nome dele nas consultas." Ex.: "localização NPC Dyter" vira `"Dyter" Medieval Dynasty location` e `Dyter Medieval Dynasty onde fica`.
- Para jogo, mod ou software: uma das consultas em inglês com o nome entre aspas.
- O planejador devolve também `dominios?: string[]` (no máximo 5) quando o assunto for de nicho. Para jogos: `steamcommunity.com`, `fandom.com`, `reddit.com`, `gamerant.com`, `thegamer.com`. Passe como `include_domains` numa das duas buscas, e a outra fica aberta.

## 4. Segunda rodada quando os trechos são fracos
Em `buscar` (`busca.ts`):
- Trecho "fraco" = nenhum trecho cita o nome próprio principal da pergunta (comparação sem acento, minúsculas). Faça uma função pura `trechosFracos(pergunta, trechos)`.
- Se for fraco: uma 2ª rodada com até 2 consultas novas geradas pelo Groq ("as primeiras não acharam; tente sinônimos, inglês, nome da missão/quest").
- Se ainda for fraco e houver URL promissora (o título cita o nome), chame o **Tavily Extract** (`POST https://api.tavily.com/extract`, `urls` com no máximo 2, `extract_depth: 'basic'` = 1 crédito a cada 5 URLs). Corte o conteúdo em `LIMITE_TRECHO` em volta do nome achado.
- Teto por pergunta: **8 créditos**. Registre os créditos usados no retorno, como hoje.

## 5. Não inventar
No prompt da resposta com trechos (o que gera a rota `pesquisa`) e no prompt sem trechos:
- "Lugar, nome, número ou passo que não estiver nos trechos: não escreva. Se os trechos não respondem, diga 'Não achei nas fontes' e cite o que achou de mais próximo."
- Sem trechos e pergunta factual de nicho (jogo, NPC, missão, item): nunca responder de memória. Diga que a busca não achou e sugira a pergunta mais específica.
- Toda resposta de pesquisa termina com as fontes (já existe `fontesDe`; confira que aparece também na 2ª rodada).

## 6. Memória de pesquisas
- A pergunta "trechos fracos" **não** é salva em `web_searches` (para não reaproveitar resposta ruim).

## 7. Testes (`pnpm.cmd test`, em `regras.test.ts` ou num `busca.test.ts` novo)
1. `conversaEhSensivel`: assistente falando "lucro/saldo do jogo" não marca. Dono escrevendo "meu saldo" marca. Mensagem do assistente com `sensitive: true` marca.
2. `escolherRota("Qual a localização exata do NPC Dyter?")` dá `pesquisa`.
3. `trechosFracos`: trechos sem "dyter" são fracos; com "Dyter" não são.
4. Teto de créditos: a soma das rodadas nunca passa de 8 (mock do fetch).
5. O planejador recebe o histórico com "Medieval Dynasty" e a consulta inclui o nome (teste com `conversar` simulado).

## Ao terminar
- `pnpm.cmd test` passando.
- Commit com mensagem curta em português.
- Não publique a função nem gere versão: o Claude faz isso na revisão.
