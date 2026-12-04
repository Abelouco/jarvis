# Ficha: respostas curtas, diretas e eficientes (v0.2.23)

Leia `CLAUDE.md` e `AGENTS.md` (Alfred) antes. Responda e comente em português do Brasil.

## Regras de sempre (não quebrar)
1. Toque só nos arquivos listados abaixo e nos testes. Não mexa em `apps/`.
2. **Nunca grave nada no disco C:.**
3. **Não compile Rust, não rode o app, não mate processos.**
4. Arquivos em **UTF-8**.
5. **Custo zero:** só Groq e Gemini grátis. Lembre que o Groq grátis aceita no máximo **8.000 tokens por minuto**: chamada com texto grande vai pelo `conversarGrande` (`pesquisa/llm.ts`), que tenta o Gemini antes.
6. Conversa sensível continua só no Groq e nunca sai para a internet. Não mude `conversaEhSensivel` nem `semSensiveis`.
7. Sem deploy e sem release. No fim, deixe `docs/tarefas/revisar-respostas-curtas.md`.
8. **Os textos dos prompts abaixo foram escritos pelo Claude: copie-os como estão.** Se precisar mudar uma palavra, anote em `revisar-…` o motivo.

## Por que
As respostas estão certas, mas compridas. A da Extração, por exemplo, trouxe tabela, bônus de configuração e "base estratégica", que ninguém perguntou. A meta é o padrão do ChatGPT:
- a 1ª frase já responde;
- o formato depende do tipo de pergunta;
- nada fora do que foi perguntado.

## 1. Formato e tamanho no "Entender" (`pesquisa/entender.ts`)
Acrescente em `Entendimento`:
```ts
formato: 'local' | 'passos' | 'melhor' | 'comparacao' | 'fato' | 'explicacao';
detalhe: boolean; // true só se o dono pediu "detalhe", "explica tudo", "completo", "passo a passo detalhado"
```
- No prompt do `entender`, acrescente ao JSON pedido: `"formato"` (uma das 6 opções, com 1 exemplo de cada na regra) e `"detalhe"`.
- Função pura `formatoPadrao(pergunta)` como reserva quando o JSON falhar:
  - "onde / localização / fica" → `local`;
  - "como fazer / como faço / como obter" → `passos`;
  - "melhor / vale a pena / qual escolher" → `melhor`;
  - "diferença / vs / ou … ?" → `comparacao`;
  - "o que é / por que / como funciona" → `explicacao`;
  - o resto → `fato`.

## 2. Moldes de resposta (`pesquisa/moldes.ts`, novo)
Exporte `MOLDES: Record<Formato, string>` com estes textos, exatamente como estão:
- `local`: "1ª frase: onde fica (região, ponto de referência, direção a partir de um lugar conhecido). Depois, no máximo 2 linhas: como chegar ou o que precisa estar ativo (missão, hora do dia). Até 70 palavras."
- `passos`: "1ª frase: onde/com o quê se faz. Depois lista numerada de no máximo 5 passos curtos (verbo no início). Se houver requisito (desbloqueio, nível, ferramenta), uma linha 'Requisitos:' antes da lista. Até 120 palavras."
- `melhor`: "1ª frase: a resposta (o melhor é X). Depois 2 ou 3 motivos curtos em lista, cada um com o dado que comprova (número, comparação). Até 90 palavras."
- `comparacao`: "1ª frase: qual vence e em quê. Depois uma tabela de no máximo 4 linhas e 3 colunas. Até 120 palavras."
- `fato`: "1 ou 2 frases com a resposta e o dado principal. Até 50 palavras."
- `explicacao`: "1ª frase: a resposta em linguagem simples. Depois até 3 tópicos curtos. Até 120 palavras."

Com `detalhe: true`, os limites dobram e uma seção extra é permitida.

## 3. Regras de escrita (`pesquisa/escrever.ts`, `blocoEscrita`)
Troque a linha "- Estrutura: …" por estas, exatamente como estão:
```
- FORMATO desta resposta: ${MOLDES[ent.formato]}
- Responda à PERGUNTA, não ao tema. Fato verdadeiro mas que não ajuda a responder (curiosidade, contexto histórico, dica geral, configuração do jogo) fica de fora.
- Sem título, sem introdução ("Para fazer X no jogo Y…" repetindo a pergunta), sem conclusão ("Portanto…", "Em resumo…").
- "Observação" só se as fontes divergirem sobre o ponto principal, em 1 frase.
- "Não achei nas fontes" só se o ponto PRINCIPAL ficou sem resposta, 1 vez, no fim, em 1 frase. Detalhe secundário sem fonte: apenas omita.
```
Também em `escrever.ts`, adicione 3 exemplos curtos antes das regras, dentro de um bloco `EXEMPLOS DE BOAS RESPOSTAS (copie o estilo, não o conteúdo):`:
```
P: Onde fica o NPC Dyter no Medieval Dynasty?
R: Num acampamento de caça cercado a noroeste de Hornica, no canto noroeste do círculo amarelo da missão "Uniegost's Story VI" [1]. Ele só aparece com essa missão ativa [2].

P: Como fazer carne seca no Medieval Dynasty?
R: Na Cabana de Caça (Hunting Lodge), que já vem com o secador [1].
Requisitos: Cabana de Caça I desbloqueada (Sobrevivência) [1].
1. Construa a Cabana de Caça I.
2. Tenha carne crua no inventário.
3. Interaja com o secador (E) e escolha Carne Seca [1].

P: Qual o melhor item para vender no mercado?
R: Mel, pela maior margem por unidade [1].
- Custa pouco para produzir no apiário [1].
- Vende bem o ano todo [2].
```

## 4. Checagem de relevância (`pesquisa/verificar.ts`)
- No prompt do verificador, cada frase passa a ter dois campos: `{"i":1,"apoiada":true,"relevante":true}`.
- Acrescente esta linha ao prompt, exatamente como está: `Relevante = ajuda a responder a PERGUNTA (não só o tema). Curiosidade, dica geral ou contexto que o dono não pediu = NÃO relevante.`
- Envie também a `pergunta_completa` no conteúdo `user` do verificador.
- Frase com `relevante: false` sai como a não apoiada, **exceto a 1ª frase**, que nunca é removida por relevância.
- `lerVeredito` continua aceitando o formato antigo, sem `relevante`, sem quebrar.

## 5. Editor final (`pesquisa/editor.ts`, novo)
`editar(texto, ent, fn)`:
- Chama o Groq `openai/gpt-oss-20b` (texto pequeno, rápido), `temperatura: 0`, `maxTokens: 900`, com este system, exatamente como está:
```
Você é editor. Encurte a resposta abaixo sem perder nenhum fato, número, nome ou citação [n].
- Corte repetição, introdução que repete a pergunta, conclusão, enfeite e adjetivos vazios.
- Mantenha o formato (lista/tabela) e a 1ª frase como resposta direta.
- Não acrescente nada. Não mude citações. Responda só com o texto final.
```
- **Proteções**:
  - se a saída perder alguma citação `[n]` que existia, ou ficar mais longa, ou vier vazia, use o texto original;
  - se o original já tiver até 60 palavras, nem chame o editor.
- Roda em `redigir.ts`, depois da verificação e antes do `citarFontes`.

## 6. Chat sem pesquisa (`index.ts`, `sistemaPara`)
Acrescente estas duas regras ao bloco geral de estilo, exatamente como estão:
```
- Padrão: curto e direto. A 1ª frase responde. Até ~80 palavras, salvo se o dono pedir detalhe ou se for código.
- Sem introdução repetindo a pergunta e sem conclusão "Em resumo"/"Portanto".
```

## 7. Conjunto de avaliação (`supabase/functions/pesquisa_teste/`)
- `perguntas.json`: estas 10 perguntas, com o que a resposta certa precisa conter (`deve_ter`, termos sem acento e minúsculos) e o limite de palavras:
  1. "Qual a localização exata do NPC Dyter no Medieval Dynasty?" → `["hornica","noroeste"]`, 80 palavras.
  2. "Como fazer carne seca no Medieval Dynasty?" → `["cabana de caca","secador"]`, 130.
  3. "Qual a melhor forma de subir Extração no Medieval Dynasty?" → `["arvore"]`, 100.
  4. "Qual a melhor opção para vender no mercado em Medieval Dynasty?" → `[]`, 100.
  5. "Quem ganhou a Copa do Mundo de 2022?" → `["argentina"]`, 50.
  6. "Qual a capital da Austrália?" → `["canberra"]`, 40.
  7. "Como funciona a fotossíntese?" → `["luz","glicose"]`, 130.
  8. "Qual a diferença entre SSD e HD?" → `["velocidade"]`, 130.
  9. "Quanto tempo leva para cozinhar um ovo cozido?" → `["minutos"]`, 50.
  10. "Onde fica o Monte Roraima?" → `["venezuela"]`, 70.
- `index.ts` da `pesquisa_teste` passa a aceitar `?i=0..9`, lendo dessas perguntas. Ele roda o mesmo caminho do chat: `buscar` → `redigir` (com o editor).
- Ele devolve `{ resposta, palavras, ms, tem_tudo, nota }`. A `nota` vem do Gemini (`conversarGrande`, JSON) com este prompt:
```
Dê notas de 0 a 10 para a resposta: "certa" (bate com as fontes e responde o que foi perguntado), "direta" (1ª frase responde, sem enrolação) e "enxuta" (sem nada desnecessário). JSON: {"certa":n,"direta":n,"enxuta":n,"motivo":"1 frase"}.
```
- `scripts/avaliar-respostas.mjs`: recebe a URL e a chave anon por variável de ambiente (`PESQUISA_TESTE_URL`, `SUPABASE_ANON`), chama as 10 perguntas **uma de cada vez** e imprime uma tabela: nº, palavras/limite, tem_tudo, certa/direta/enxuta, ms. No fim, a média.
  - **Não** grave a chave no arquivo nem no git.
  - Saída em `D:\JARVIS\docs\avaliacoes\AAAA-MM-DD.md`.

## 8. Testes (`pnpm.cmd test`)
1. `formatoPadrao`: "onde fica X" → `local`; "como fazer X" → `passos`; "melhor X" → `melhor`; "X ou Y?" → `comparacao`.
2. `MOLDES` tem os 6 formatos, e cada texto cita um limite de palavras.
3. `blocoEscrita` inclui o molde do formato e os 3 exemplos.
4. `lerVeredito`: frase `relevante:false` sai; a 1ª frase nunca sai por relevância; o formato antigo, sem `relevante`, continua funcionando.
5. `editar`: se a saída perde `[2]`, volta o original; se fica mais longa, volta o original; com até 60 palavras não chama o modelo (mock conta as chamadas).
6. `perguntas.json` tem 10 itens válidos (`pergunta`, `deve_ter[]`, `max_palavras`).

## Ao terminar
- `pnpm.cmd test` passando.
- Commit curto em português, terminando com "Feito no Cursor".
- `docs/tarefas/revisar-respostas-curtas.md` com as dúvidas.
- Não publique: o Claude publica `ia_conversar` e `pesquisa_teste`, roda a avaliação, compara com a anterior, só deixa no ar se a média subir e apaga a `pesquisa_teste` no fim.
