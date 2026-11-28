# Ficha para o Cursor — aba Finanças nova: painel de verdade, bonito e completo

Leia antes: `CLAUDE.md` (inclusive as regras do banco) e o código atual:
- `apps/desktop/src/abaFinancas.ts` (332 linhas);
- `packages/core/src/financasApi.ts`;
- `packages/core/src/financas.ts` (regras puras);
- `supabase/migrations/0021*.sql`.

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile`.** Faça só o que está aqui. Se algo não fechar com o código, pare e escreva a dúvida no fim do commit.

## Problema
Hoje a aba é um formulário, três números e listas simples. Ela deve virar um **painel financeiro**: entender o mês num olhar, com gráficos, cartões com fatura e limite, parcelas e a vencer.

As funções vêm do Néctar, a referência de recursos: contas e cartões, fatura, fixas e parceladas, saldos, mês, a vencer. O **visual é o do J.A.R.V.I.S.**: escuro, ciano e vidro, com as mesmas variáveis `--rgb-*` de `estilo.css`, funcionando nos temas claro e escuro. **Não copie** a aparência de outro app.

## Regras gerais
- **Sem biblioteca nova de gráficos.** Todo gráfico é SVG feito à mão, em funções puras que devolvem string, num arquivo novo `apps/desktop/src/graficos.ts`.
- Valores sempre em centavos (`bigint`/`number`) até a hora de mostrar. Formate com `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`.
- **Todo texto do usuário passa por `esc`** (descrição, categoria, nome da conta).
- **Valores escondidos:** o botão de olho no topo da aba borra todos os valores com `filter: blur(6px)`. A escolha fica guardada em `localStorage` (`fin-ocultar`).
- O formulário de lançar **não fica mais fixo no topo**. Ele vira o botão `+ Lançar`, que abre uma gaveta lateral com o mesmo formulário de hoje (mantenha a lógica e os campos).

## 1. Migração `0027_financas_visual.sql`
- `alter table fin_accounts add column if not exists credit_limit_cents bigint check (credit_limit_cents is null or credit_limit_cents >= 0);`
- `alter table fin_accounts add column if not exists color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$');`
- Aplique no Supabase (`pmqxeikcnuywvcxkeoep`).
- No core, `salvarConta` aceita `credit_limit_cents` e `color`.
- Na ferramenta `financas_salvar_conta` (ou o nome equivalente em `ia_conversar/financas.ts`), aceite `limite` em reais e converta para centavos com a função que já existe.

## 2. Regras puras novas em `packages/core/src/financas.ts`
Tudo com teste em `financas.test.ts`, ou no arquivo de teste que já existe:
1. `porCategoria(lancamentos, mes)`:
   - entram só as despesas do mês;
   - devolve `{categoria, cents, pct}[]`, em ordem decrescente;
   - sem categoria vira `'Outros'`;
   - acima de 6 categorias, junta o resto em `'Outros'`.
2. `serieMeses(lancamentos, mesFinal, n = 6)` devolve `{mes:'AAAA-MM', receitas, despesas}[]`, do mais antigo para o mais novo, com zero nos meses vazios.
3. `comparativo(atual, anterior)` devolve `{delta_cents, pct}`. Se o anterior for 0, `pct` é `null`.
4. `usoCartao(fatura_cents, limite_cents)` devolve `{pct, disponivel_cents}`. Sem limite, devolve `null`.
5. `parcelasAtivas(lancamentos, hoje)` agrupa por compra parcelada (use o campo de grupo/parcela que a 0021 já tem: confira o nome) e devolve `{descricao, parcela_atual, total_parcelas, valor_parcela_cents, restante_cents}[]`.

Copie as regras para `ia_conversar/financas_regras.ts` **só** se o servidor for usar alguma delas. Se copiar, mantenha o teste de cópia idêntica que já existe.

## 3. Layout da aba (de cima para baixo)
**Topo:** título "Finanças", o seletor de mês ‹ Nov 2026 › (já existe), o botão de olho e o botão `+ Lançar`.

**Faixa 1 — 4 cartões de número** (grade de 4 colunas; 2 abaixo de 900 px):
- **Saldo total**: a soma das contas e carteiras, sem os cartões;
- **Receitas do mês**;
- **Despesas do mês**;
- **Faturas abertas**: a soma dos cartões.

Cada cartão mostra:
- o valor grande, com fonte tabular;
- uma linha pequena com o comparativo do mês anterior: "▲ 12% vs out" em verde, ou "▼ 8%" em vermelho. Para despesas, a cor se inverte: subir é vermelho;
- um sparkline SVG de 6 meses (80×24, sem eixos).

**Faixa 2 — dois gráficos lado a lado:**
- **Rosca "Onde foi o dinheiro"** (`graficos.ts` → `rosca(fatias, total)`):
  - SVG de 180 px com o total do mês no centro;
  - legenda ao lado com cor, nome, valor e %;
  - passar o mouse numa fatia destaca a linha da legenda e o contrário também, só com CSS e `data-`.
  - Use uma paleta fixa de 7 cores derivadas do tema, como variáveis CSS `--fin-c1..c7`, legíveis no claro e no escuro.
- **Barras "Últimos 6 meses"** (`barras(serie)`):
  - receita e despesa lado a lado por mês;
  - eixo com os rótulos dos meses ("jun", "jul"…);
  - linha de grade fraca;
  - `title` com os valores em cada barra;
  - o mês selecionado destacado.

**Faixa 3 — três colunas:**
- **Cartões:**
  - um "cartão de crédito" visual por cartão: um retângulo arredondado com gradiente na `color` da conta (ou ciano), o nome, o valor da fatura atual, "fecha dia X · vence dia Y" e uma barra de uso do limite;
  - a barra fica vermelha acima de 80%;
  - abaixo do cartão, "Disponível R$ …".
  - Clicar no cartão filtra a lista de lançamentos por ele.
- **A vencer:**
  - linha do tempo dos próximos 30 dias, com as contas fixas, as faturas e os lançamentos "a pagar";
  - cada item mostra a data ("hoje", "amanhã", "sex 05"), a descrição, o valor e o botão `✓ pago`, que usa os `marcarPago`/`pagarFixa` que já existem;
  - o que está atrasado vem no topo, em vermelho.
- **Parcelas:**
  - lista de `parcelasAtivas`, com a descrição, "3/10", a parcela e o quanto falta;
  - uma mini barra de progresso.

**Faixa 4 — Lançamentos do mês:**
- tabela agrupada por dia, com o cabeçalho do dia e o total do dia à direita;
- cada linha tem:
  - um ícone de categoria: um círculo com a inicial, na cor da categoria da rosca;
  - a descrição;
  - a conta, em texto pequeno;
  - o valor, verde para receita e vermelho para despesa, alinhado à direita;
  - os botões de apagar e marcar pago, que já existem.
- Busca por texto e filtro por tipo e conta no cabeçalho da tabela.
- Estado vazio com uma frase útil: "Nada lançado em novembro. Diga 'gastei 45 no mercado' ou toque em + Lançar."

## 4. Visual
Todo o CSS fica em `estilo.css`, com prefixo `.fn-`.
- Os cartões usam o mesmo vidro dos outros painéis: fundo `rgba(var(--rgb-painel), .6)`, borda 1 px fraca, raio 14 px e `backdrop-filter` se já for usado no app.
- Números grandes: `font-variant-numeric: tabular-nums`.
- Animação de entrada curta: 150 ms de opacidade. Nada que pisque.
- Sem rolagem horizontal até 1.100 px de largura.

## 5. Desempenho
- Uma carga só por mês: `painel(mes)` e `lancamentos` dos 6 meses para a série, em `Promise.all`.
- Redesenhe só quando mudar: use a mesma ideia de `assinatura` da aba Memória.
- Os eventos de `fin_*` em `jarvis.aoEvento` recarregam o mês aberto, com debounce de 300 ms.

## Pronto quando
- `pnpm.cmd test` passa (hoje são 84), com os testes novos das 5 regras.
- Typecheck limpo em `apps/desktop` e `packages/core`.
- Migração 0027 aplicada. `ia_conversar` publicada, se você mudou a ferramenta de conta.
- Teste com `pnpm desktop`, com dados de exemplo lançados **pela conversa**: 1 cartão com limite, 1 conta, 1 compra parcelada em 10x, 2 fixas e 8 despesas em 4 categorias. Confira:
  - os gráficos;
  - a barra de limite;
  - o "✓ pago";
  - o olho;
  - o tema claro e o escuro;
  - a janela estreita.
- Tire prints do tema escuro e do claro e diga no commit onde estão.
- Commit em português com `Co-authored-by: Cursor <cursoragent@cursor.com>`. **Não** rode o release: a v0.2.8 é do Claude, depois da revisão.
