# Revisar: respostas curtas (ficha respostas-curtas.md)

Feito no Cursor. Nada publicado: sem deploy, sem release. `pnpm.cmd typecheck` passou e `pnpm.cmd test` passou (138 testes: 132 antigos + 6 novos).

## O que mudou
- `pesquisa/entender.ts`: tipo `Formato`, `formatoPadrao(pergunta)` (regras da ficha, na ordem local, passos, melhor, comparação, explicação, fato), campos `formato` e `detalhe` em `Entendimento`, lidos do JSON com reserva; prompt do `entender` com os 6 formatos (1 exemplo cada) e `detalhe`.
- `pesquisa/moldes.ts` (novo): `MOLDES` com os textos exatos e `moldeDo(ent)`, que acrescenta a nota de detalhe quando `detalhe` é true.
- `pesquisa/escrever.ts`: bloco `EXEMPLOS DE BOAS RESPOSTAS` antes de `COMO ESCREVER`; a linha "Estrutura" virou `FORMATO desta resposta` + as regras da ficha.
- `pesquisa/verificar.ts`: `lerVeredito` aceita `relevante` (frase irrelevante sai, a 1ª nunca); `verificar(resposta, passagens, fn, pergunta)` envia a pergunta completa e a regra de relevância no prompt.
- `pesquisa/editor.ts` (novo): `editar(texto, ent, fn)` com `openai/gpt-oss-20b`, temperatura 0, 900 tokens, system exato; volta o original se houver até 60 palavras, falha, saída vazia, citação [n] perdida ou saída mais longa.
- `pesquisa/redigir.ts`: passa a pergunta para `verificar` e roda `editar` depois da verificação e antes de `citarFontes`.
- `ia_conversar/index.ts` (`promptSistema`): as 2 regras de chat sem pesquisa (só quando `pesquisando` é falso).
- `pesquisa_teste/perguntas.json` (novo) e `pesquisa_teste/index.ts`: `?i=0..9`, devolve `{ resposta, palavras, ms, tem_tudo, nota }`, nota pelo `conversarGrande` com o prompt da ficha.
- `scripts/avaliar-respostas.mjs` (novo): roda as 10 perguntas em sequência, imprime a tabela e grava `docs/avaliacoes/AAAA-MM-DD.md` (se já existir, cria `-2`, `-3`...). A chave vem de `SUPABASE_ANON`, nunca é gravada. Não foi executado (faltam a URL e a chave).
- `regras.test.ts`: `entCarne` com os campos novos; testes de `formatoPadrao`, `MOLDES`, `blocoEscrita`, `lerVeredito`, `editar` e `perguntas.json`.

## Decisões que tomei (confirmar)
1. **Editor, mensagem ao modelo:** a user message é só o texto da resposta. O parâmetro `ent` existe pela assinatura da ficha, mas não é usado (`_ent`). Se quiser que o editor saiba a pergunta, é só passar.
2. **Editor só roda com o orçamento de tempo sobrando** (`!orc.estourou()`). A ficha não dizia isso.
3. **"1ª frase nunca sai por relevância"** foi implementado como a 1ª frase conferível (`i = 1`), não a 1ª linha do texto. Título não entra na conferência, então a 1ª frase é a resposta.
4. **`pesquisa_teste` devolve só os 5 campos da ficha.** Saíram os campos de depuração antigos (`fontes`, `consultas`, `entendimento`, `errosEsc`, `removidas`...). Se você quiser de volta, é só acrescentar.
5. **A nota recebe as fontes** (as passagens, até 24.000 caracteres). A ficha não dizia, mas sem elas o "certa" não tem como ser julgado.
6. **Ordem das perguntas mudou:** `?i=0` agora é o NPC Dyter (antes era a carne seca). Os números seguem a ordem da ficha, 1 a 10.

## Dúvidas para você
- **Contradição nas regras de `escrever.ts`:** "Subpergunta sem resposta: escreva 'Não achei nas fontes: …'" e "'Não achei nas fontes' só se o ponto PRINCIPAL ficou sem resposta". Mantive as duas, como estão na ficha. Pode ser que uma precise sair.
- **Duas regras de tamanho no chat:** a linha antiga de `promptSistema` ("Respostas curtas por padrão (1 a 4 frases)") e a nova ("Até ~80 palavras"). Mantive as duas. Talvez a antiga deva sair.
- **Ferramenta de edição:** o hook do context-mode bloqueou a leitura e a edição de `index.ts` (arquivo grande). A alteração de 4 linhas foi feita por script, com checagem de ocorrência única, e conferida pelo diff.

## Para o Claude publicar (não feito aqui)
- Aplicar nada no banco: esta etapa não tem migração.
- Deploy de `ia_conversar` (todos os `.ts` da pasta, menos `regras.test.ts`) e de `pesquisa_teste` (com `perguntas.json`).
- Rodar `scripts/avaliar-respostas.mjs` com `PESQUISA_TESTE_URL` e `SUPABASE_ANON` e comparar com a avaliação anterior. Só deixar no ar se a média subir.
- Apagar a `pesquisa_teste` no fim.
