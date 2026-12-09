# Ficha para o Cursor: "O que fazer?" (análise de investimentos)

Leia antes:
- `CLAUDE.md`;
- `docs/investimentos.md`: o desenho aprovado. **Esta ficha manda em caso de dúvida.**
- `TERMOS-DE-USO.md`, seção 6;
- `apps/desktop/src/abaFinancas.ts` (card "Saldo em contas", linha com `num('fn-num-saldo'…)`) e `estilo.css`;
- `packages/core/src/financas.ts` (`saldoConta`, `aVencer`, `dividaCartao`, `serieMeses`) e `financasApi.ts`;
- `supabase/functions/ia_conversar/financas.ts`, `provedores.ts`, `sensivel.ts` (como chamar só o Groq);
- `supabase/migrations/0014_avisos.sql` (exemplo de `pg_cron`, só como referência) e `.github/workflows/release-pc.yml` (formato de workflow).

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile`. Tudo o que você gerar fica em `D:\JARVIS`.** Nada de compilar Rust: esta ficha não toca em `src-tauri`. Se algo não fechar com o código, pare e escreva a dúvida no fim do commit.

## Regras de segurança (numeradas; o Claude confere uma por uma na revisão)

1. **Palavras proibidas** em qualquer texto mostrado ao usuário por esta funcionalidade, inclusive o texto que o Groq escrever: `compre`, `compra`, `comprar`, `invista`, `investir em`, `recomendamos`, `recomendação de compra`, `aplique`, `venda`, `garantido`, `sem risco`. Use "possibilidade", "pode considerar", "cumpre os critérios".
   - Crie `PROIBIDAS` e `limparTexto(txt)` em `packages/core/src/investimentos.ts`. A função troca o texto inteiro pelo modelo pronto quando acha uma palavra proibida, sem tentar consertar.
   - O teste varre **todos** os modelos de texto do arquivo.
2. **Modo completo só para o dono.**
   - A ação `analisar` da Edge Function compara `user.id` com `Deno.env.get('JARVIS_DONO_ID')`.
   - Sem o secret ou com um id diferente: **403** `{ erro: 'so_dono' }`, sem ler nenhuma tabela `fin_*`.
   - O app nunca decide o modo sozinho: ele pergunta ao servidor (`acao: 'modo'` → `{ modo: 'completo' | 'educativo' }`).
3. **Modo educativo não lê dados financeiros do usuário.**
   - A ação `simular` recebe só `{ valor_centavos, perfil }`.
   - Ela **não** consulta `fin_accounts`, `fin_transactions` nem `fin_recurring`, e **não** devolve valor por ativo: só por classe.
   - O campo de valor na tela começa **vazio**, nunca é preenchido com o saldo, e mostra o rótulo "Valor fictício para simular".
4. **IA:** só o modo completo chama o Groq (pelo caminho de `provedores.ts`, marcado sensível). **Nunca o Gemini.** O modo educativo não chama IA nenhuma.
5. **Nenhuma ordem:** nada de link "comprar", integração com corretora ou abertura do site de corretora.
6. **Segredos:** `BRAPI_TOKEN` e `SUPABASE_SERVICE_ROLE_KEY` só como secrets do GitHub Actions. Nunca no app, no repositório ou em log.
7. **Faixa de aviso** fixa no topo da página, nos dois modos, com o texto exato:
   > Conteúdo informativo, não é recomendação de investimento. O J.A.R.V.I.S. não tem registro na CVM e não executa ordens. A decisão é sua.

   Logo depois, o link "Termos de uso" para `TERMOS-DE-USO.md` no GitHub.
8. **Números reais do dono nunca vão para o repositório** (testes só com dados inventados).
9. Canal do Realtime, se usar algum: `canalUnico` (o teste `canais.test.ts` barra nome fixo).

## 1. Migração `supabase/migrations/0036_investimentos.sql`

- **Tabelas de mercado** (sem `user_id`, exceção aprovada no desenho):
  - criar as quatro do desenho: `mercado_ativos`, `mercado_indicadores`, `mercado_notas` e `mercado_macro`;
  - chave de `mercado_indicadores` e `mercado_notas`: `(ticker, data)`; de `mercado_macro`: `data`;
  - RLS ligado; policy `select` para `authenticated`; nenhuma policy de escrita (só o `service_role` escreve);
  - sem trigger de `events`.
- **Tabelas do usuário** `invest_profiles` e `invest_analyses`:
  - seguir as regras do banco: `user_id` com RLS por dono, `updated_at` com trigger, `deleted_at`, trigger `log_entity_event`;
  - `invest_profiles`: uma linha viva por usuário (índice único parcial `where deleted_at is null`);
  - `invest_analyses`: `dia date`, `base_cents bigint`, `carteira jsonb`, `metodo text`. Único por `(user_id, dia)` com `deleted_at is null`.

## 2. Regras puras: `packages/core/src/investimentos.ts` (+ teste `investimentos.test.ts`, incluído no `test` do `package.json`)

Funções, todas puras e em centavos:
- `perfilDoQuestionario(respostas)` → `'conservador' | 'moderado' | 'arrojado'`.
  - 7 perguntas, definidas em `PERGUNTAS` com as alternativas e os pontos de cada uma: prazo, reserva, reação a uma queda de 20%, experiência, renda estável, objetivo, parte da renda guardada.
  - Faixas: soma ≤ 10 conservador, ≤ 17 moderado, acima arrojado.
- `DIVISAO[perfil]`: a tabela do desenho (as porcentagens somam 100).
- `reservaAlvo(serie3meses)` = 6 × média das despesas.
- `disponivel({ saldo, aVencer30, faturas, reservaAtual, reservaAlvo })` → `{ disponivel, paraReserva }`. Nunca negativo.
- `notaAcao(ind, setor)`, `notaFii(ind, macro)`: os critérios **exatamente** como no desenho. Devolvem `{ nota, criterios: { id, ok, valor, explicacao }[] }`; critério sem dado conta como `ok: false` com a explicação "sem dado".
- `escolher(notas, classe, valorClasse, precos)` (só o modo completo): de 3 a 5 ativos com nota ≥ 7, no máximo 2 por setor, cotas inteiras. A sobra vai para o Tesouro Selic.
- `simular(valor, perfil)` (educativo): só `{ classe, valor, prazo }[]`.
- `textoPronto(fatos)`: o motivo sem IA, montado com os fatos.
- `PROIBIDAS` e `limparTexto` (regra 1).

Testes, todos com dados inventados:
- soma da divisão = 100 nos três perfis;
- `disponivel` com saldo 10.000,00, a vencer 1.500,00, faturas 800,00, reserva atual 3.000,00 e alvo 6.000,00 → disponível 4.700,00 e para a reserva 3.000,00;
- saldo menor que os descontos → disponível 0;
- ação com todos os critérios → 10; banco sem margem → critérios 4 e 5 tratados como no desenho;
- FII com P/VP 1,10 → critério 2 falso;
- `escolher` nunca põe 3 ativos do mesmo setor e devolve cotas inteiras;
- `simular` não devolve nenhum ticker;
- `limparTexto('Compre agora')` devolve o modelo pronto, e cada modelo de texto passa sem trocar.
- **Cópias:** a Edge Function e o script da Action usam cópias deste arquivo (`supabase/functions/investimentos/regras.ts` e `scripts/mercado/regras.ts`), conferidas por teste de cópia idêntica, como em `financas_regras.ts`.

## 3. GitHub Action `.github/workflows/mercado-diario.yml` + `scripts/mercado/`

- Agenda: `cron: '0 0 * * 2-6'` (21:00 de Brasília, de segunda a sexta), mais `workflow_dispatch`.
- Node 20, sem dependência nova pesada. Zip com `unzipper` ou `fflate`; CSV com um parser simples próprio.
- Passos em `scripts/mercado/atualizar.ts`:
  1. **Banco Central SGS:** séries 432 (Selic), 12 (CDI) e 433 (IPCA). Focus pela API Olinda (IPCA e Selic esperados para 12 meses). → `mercado_macro`.
  2. **Tesouro Transparente:** baixa o CSV de preços e taxas e guarda só a última data de cada título. Também grava a média de 5 anos da taxa do IPCA+.
  3. **Universo:** `scripts/mercado/universo.json`, com as 100 ações e os 50 FIIs (o Cursor monta a primeira lista pelos mais negociados e anota a data). Mais de 160 tickers: a Action falha com erro claro.
  4. **brapi:** uma chamada por ticker (o plano grátis aceita 1 por chamada), com pausa de 300 ms. Erro 429: para e grava o que já tem. Preço, liquidez, P/L e P/VP do plano básico.
  5. **CVM** (só às segundas ou com `workflow_dispatch`): DFP e ITR (lucro de 5 anos, ROE, margem, dívida líquida/EBITDA) e o informe mensal de FII (PL, cotistas, rendimentos). Os nomes de colunas da CVM mudam: leia pelo cabeçalho, nunca pela posição, e aceite `CNPJ_Fundo` ou `CNPJ_Fundo_Classe`.
  6. Calcula as notas com `regras.ts` e grava `mercado_indicadores` e `mercado_notas` com `upsert`.
- Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BRAPI_TOKEN`. O Claude cadastra; o Cursor só usa os nomes.
- Log: só contagens ("142 cotações, 3 falhas"), nunca chave.

## 4. Edge Function `supabase/functions/investimentos/index.ts` (com JWT)

Ações no corpo `acao`:
- `modo` → `{ modo }` (regra 2).
- `perfil_salvar` `{ respostas }` → calcula o perfil no servidor e grava `invest_profiles`.
- `simular` `{ valor_centavos }`:
  - usa o perfil salvo (sem perfil: erro `sem_perfil`);
  - devolve `{ divisao, listas: { acoes, fiis, tesouro }, data_dados }`;
  - as listas trazem só os ativos com nota ≥ 7, com o placar e os critérios, em ordem alfabética dentro de cada placar;
  - limite: `valor_centavos` entre 100,00 e 10.000.000,00.
- `analisar` `{ refazer?: boolean }` (só o dono):
  - se já existe a análise do dia e `refazer` não veio, devolve a gravada;
  - senão: lê contas, lançamentos e fixas do dono, usa `saldoConta`, `aVencer` (30 dias) e `dividaCartao` das cópias de regras, calcula `disponivel` e `escolher`;
  - para cada ativo escolhido, pede ao Groq 2 a 3 frases **só com os fatos dados** (prompt com os fatos em JSON e a lista `PROIBIDAS`), passa por `limparTexto` e cai para o `textoPronto` se o Groq falhar ou passar de 6 s;
  - motivos de ativos que já estavam na análise anterior são reaproveitados, sem chamar o Groq de novo;
  - grava `invest_analyses` e devolve tudo.
- `historico` (só o dono): os últimos 30 dias de `invest_analyses`, sem o texto dos motivos.

## 5. Core: `jarvis.investimentos` em `packages/core/src/jarvis.ts`

`modo()`, `salvarPerfil(respostas)`, `perfil()` (lê `invest_profiles` direto no Supabase), `simular(valorCentavos)`, `analisar(refazer?)`, `historico()`, todos por `sb.functions.invoke('investimentos', …)`. Siga o padrão de `financasApi.ts` para os erros (`erroHumano`).

## 6. Tela: `apps/desktop/src/abaInvestimentos.ts`

- **Botão:** dentro do card `fn-num-saldo`, no canto superior direito, um botão pequeno `button.fn-oque` com o texto "O que fazer?".
  - Discreto: tamanho da fonte do `<span>` do título, borda de 1 px nas cores do tema (`--rgb-*`), funcionando no tema claro e no escuro.
  - Clique abre a página.
- **Página:** um painel que cobre a aba Finanças, com "← Voltar" no topo e o Esc também voltando. Não é uma aba nova.
- Ordem, nos dois modos:
  1. a faixa da regra 7;
  2. sem perfil: o questionário, uma pergunta por vez, com barra de progresso;
  3. o perfil atual, com o botão "Refazer perfil".
- **Modo completo:**
  - card "Base": saldo, − a vencer em 30 dias, − faturas, − reserva que falta = disponível;
  - card "Reserva", se faltar;
  - divisão por classe em barra horizontal, com o prazo (curto, médio ou longo) de cada classe;
  - um card por ativo: ticker, nome, nota (ex.: 8/10), critérios com ✓/✗ (cada um com `title` explicando), quanto e quantas cotas, prazo e motivo;
  - rodapé "Dados de DD/MM às 21:00", o botão "Atualizar" (que chama `analisar(true)`) e um histórico recolhido.
- **Modo educativo:**
  - campo "Valor fictício para simular" (vazio, máscara de reais) e o botão "Simular";
  - a divisão por classe com valores;
  - listas "Cumprem os critérios do método" por classe, sem nenhum valor por ativo;
  - seção "Como o método funciona" com os critérios do desenho escritos para leigo.
- Sem dados do dia: mostra os do último dia, com o aviso "Dados de DD/MM (a atualização de hoje ainda não chegou)".
- Estados de carregando e erro, como na aba Finanças. Use `esc()` em todo texto vindo do servidor.

## 7. Entrega

- `pnpm test` passando (inclui os testes novos e os de cópia).
- `pnpm -C apps/desktop build` (só o Vite/TypeScript, **sem** Tauri) sem erro.
- Um commit só, com a mensagem `Investimentos: página "O que fazer?" (completo do dono e simulação educativa)`. No fim da mensagem, a lista do que ficou em dúvida.
- **Não publique nada:** a migração, a Edge Function, os secrets e a primeira rodada da Action ficam com o Claude.
