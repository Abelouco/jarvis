# Ficha para o Cursor — finanças v2 (cartão certo, bandeiras, bancos, moedas, fixas com fim) e lições que funcionam

Leia antes: `CLAUDE.md` (regras do banco) e o código atual:
- `apps/desktop/src/abaFinancas.ts`;
- `apps/desktop/src/graficos.ts`;
- `packages/core/src/financas.ts`;
- `packages/core/src/financasApi.ts`;
- `supabase/functions/ia_conversar/financas.ts`;
- `supabase/functions/ia_conversar/licoes.ts`;
- as migrações 0021 e 0027.

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile`.** Faça só o que está aqui. Se algo não fechar com o código, pare e escreva a dúvida no fim do commit.

**Disco:** tudo o que você baixar ou gerar fica em `D:\JARVIS`. Nada vai para o C:.

---

## 1. BUG: cartão com fatura em aberto aparece sem dívida (prioridade máxima)
O dono criou um cartão informando a fatura em aberto e a data de fechamento. O cartão apareceu com o limite inteiro disponível.

**Antes de corrigir, ache a causa exata e escreva-a no commit.** Suspeitas:
- (a) o valor inicial do cartão vai para `opening_balance_cents` com o sinal errado, ou é ignorado no cálculo da fatura;
- (b) `usoCartao` usa só os lançamentos do ciclo atual, e não a dívida total;
- (c) a ferramenta da conversa não lê "fatura em aberto de X".

**Regra certa:**
- A dívida de um cartão é o valor inicial informado como fatura em aberto mais todas as despesas do cartão ainda não pagas, de qualquer ciclo, inclusive as parcelas futuras já lançadas.
- O **disponível** é o limite menos essa dívida, nunca maior que o limite.
- A **fatura atual** é o que vence no próximo vencimento.

**O que fazer:**
- Implemente `dividaCartao(conta, lancamentos)` em `financas.ts` (com a cópia do servidor e o teste de cópia idêntica).
- `usoCartao` passa a usar essa dívida.
- Testes:
  - cartão criado com limite 3.000 e fatura em aberto de 800: disponível 2.200;
  - mais uma compra de 1.200 em 10x: disponível 1.000, porque o limite compromete o total da compra;
  - pagar a fatura de 800: disponível 1.800.
- No formulário de cartão, o campo se chama **"Fatura em aberto hoje"**. Na conversa, `financas_salvar_conta` aceita `fatura_aberta` em reais. A dica do planejador: "cartão X com fatura de 500" vai em `fatura_aberta: 500`.

## 2. Bandeira do cartão
- Migração `0028_financas_v2.sql`: `fin_accounts.brand text check (brand in ('visa','mastercard','elo','amex','hipercard','diners','discover','jcb','outra'))`.
- Formulário e conversa: um campo "Bandeira" com essas opções. Na conversa, use `bandeira`.
- **Logos:** SVG oficial de cada bandeira, guardado no app em `apps/desktop/src/assets/bandeiras/<marca>.svg`.
  - Fonte: os SVGs do pacote npm `payment-icons` ou do `simple-icons` (CC0). Baixe pelo `pnpm` para dentro de `D:\JARVIS` e **copie só os SVGs usados**. Não deixe o pacote como dependência de produção.
  - Anote no commit a fonte e a licença.
- O logo aparece no canto do "cartão de crédito" desenhado, com 40 px de largura, e na lista de contas.

## 3. Bancos com logo e nome validado
- Crie `apps/desktop/src/bancos.ts` com uma lista fixa dos bancos e carteiras do Brasil: `{id, nome, apelidos[], dominio}`.
  - Ponha pelo menos estes: Nubank, Itaú, Bradesco, Banco do Brasil, Caixa, Santander, Inter, C6 Bank, PicPay, Mercado Pago, RecargaPay, PagBank/PagSeguro, Neon, Next, Original, BTG Pactual, XP, Sicoob, Sicredi, Banrisul, BRB, Safra, Will Bank, Banco Pan, Agibank, Digio, Ame, 99Pay, Wise, Nomad, Revolut.
  - Confira cada domínio oficial (ex.: `recargapay.com.br`).
- `migração 0028`: `fin_accounts.bank_id text` (o `id` da lista, ou nulo para "carteira/dinheiro").
- **Validação:**
  - ao digitar o nome de uma conta do tipo `conta`, procure na lista, sem acento, sem maiúscula e pelos apelidos;
  - achou: guarde `bank_id` e mostre o logo à esquerda do nome;
  - **não achou:** mostre o erro em vermelho embaixo do campo, `Banco não encontrado. Confira o nome (ex.: RecargaPay, Nubank).`, e **não deixe salvar**;
  - o tipo `carteira` não exige banco.
  - Na conversa, `financas_salvar_conta` faz a mesma checagem (copie a lista para o servidor, com o teste de cópia idêntica) e responde o mesmo erro.
- **Logo:**
  - `https://www.google.com/s2/favicons?domain=<dominio>&sz=64`, com `referrerpolicy="no-referrer"` e `loading="lazy"`;
  - guarde em cache no `localStorage` como data URL, para não baixar de novo;
  - se falhar, mostre um círculo com a inicial.
  - **Não** guarde o logo no banco.

## 4. Moeda e campo de dinheiro formatado
- Migração 0028:
  - `fin_accounts.currency text not null default 'BRL'`;
  - `fin_transactions.currency text not null default 'BRL'`;
  - `fin_recurring.currency text not null default 'BRL'`;
  - check em `('BRL','USD','EUR','GBP','JPY','CAD','AUD','CHF','ARS','CNY')`.
- Componente `campoDinheiro(nome, valorCents, moeda)` em `apps/desktop/src/campoDinheiro.ts`:
  - um seletor de moeda à esquerda, com bandeira em emoji, código e símbolo;
  - um input que **sempre** mostra o valor formatado em `Intl.NumberFormat` da moeda (`R$ 2.500,00`, `US$ 2,500.00`, `€ 2.500,00`);
  - a digitação funciona como uma máquina de cartão: os dígitos entram da direita (digitar 2-5-0-0-0-0 mostra `R$ 2.500,00`) e o Backspace apaga o último dígito;
  - colar "2500" ou "2.500,50" é entendido;
  - o valor real fica em `data-cents`.
- Use o componente em **todo** campo de dinheiro da aba: lançar, conta, limite, fatura em aberto e fixa.
- **Somas:**
  - cada conta soma na sua moeda;
  - os cartões do topo mostram o total em BRL só das contas em BRL e, abaixo, uma linha por moeda estrangeira ("US$ 120,00 em dólar");
  - **não** converta câmbio nesta ficha.
- Na conversa, um valor com "dólares", "US$", "euros" ou "€" vai no campo `moeda`.

## 5. Contas fixas com fim (dívidas, financiamentos)
- Migração 0028: `fin_recurring.ends_on date` (último mês, nulo = sem fim) e `fin_recurring.total_installments smallint` (opcional).
- Formulário: "Termina em" (mês/ano) **ou** "Número de parcelas". Um calcula o outro a partir do início.
- Na lista: "Financiamento do carro · 12/48 · termina em nov 2030", com barra de progresso.
- No mês seguinte ao fim, a fixa sai do "a vencer" e das somas.
- O vigia (`avisos_vigia`) não avisa uma fixa que já terminou. Confira a cópia das regras.
- Na conversa:
  - `financas_registrar_fixa` aceita `termina_em` (AAAA-MM) ou `parcelas`;
  - a dica: "financiamento de 900 por mês em 48 vezes" vira `parcelas: 48`.

## 6. Lições que funcionam de verdade
**Limpeza:** o Claude já apagou (exclusão suave) todas as lições antigas em 2026-11-28. Não mexa nos dados.

**Por que não funcionavam:**
- (1) As lições saíam vagas ("verifique a precisão antes de responder"), e o modelo ignora frase genérica.
- (2) Elas não chegam aonde o erro acontece: o `ia_tela` (ver a tela) e o escritor da pesquisa não recebem lições.
- (3) O deslike não refaz a resposta, então o dono vê a mesma coisa de novo.
- (4) Deslike repetido no mesmo assunto não muda nada.

**O que fazer:**
1. **Lição concreta, ou nada.** Em `escreverEvitar`, o JSON passa a ser `{"quando": "...", "faca": "...", "nao_faca": "...", "escopo": "..."}`.
   - Rejeite (não grave) se `quando` ou `faca` tiver menos de 12 caracteres, ou se tiver só palavras genéricas. Exporte a lista como `GENERICAS`, com `verifique`, `precisão`, `confirme`, `cuidado`, `atenção` e `detalhes`, e use-a no teste.
   - A lição gravada vira `Quando {quando}: {faca}. Não {nao_faca}.`
   - Escopos novos: `tela`, `imagens`, `financas`, `computador` (além dos atuais).
2. **Chegar aonde importa:**
   - `ia_tela` recebe do app as lições do escopo `tela` (passe-as no pedido de `ver_tela`, ou leia-as no servidor com o token do dono, que é mais simples) e as põe no prompt de sistema;
   - o escritor da pesquisa usa `pesquisa` + `imagens`;
   - o planejador do computador usa `computador`;
   - finanças usa `financas`.
3. **Deslike refaz na hora:** depois de gravar a lição, o servidor gera **uma nova resposta** para a mesma pergunta, com a lição no prompt. O app a mostra logo abaixo da antiga, com o rótulo "Refeito com a sua correção". Pergunta com ação (`cf_`, computador, e-mail, finanças) **não** é refeita automaticamente: responda "Anotei. Peça de novo quando quiser." para não repetir uma ação.
4. **Deslike repetido:**
   - se houver 2 ou mais deslikes no mesmo escopo em 24 h, a lição nova ganha `priority = 'alta'` (coluna nova `assistant_lessons.priority text default 'normal'`, na migração 0028) e vai no **topo** do prompt, escrita como REGRA OBRIGATÓRIA;
   - se houver 3 ou mais, o J.A.R.V.I.S. responde com franqueza: `Isso parece limitação técnica minha, não de instrução, Senhor. Registrei para o Claude revisar.` e grava um aviso (`notices`) do tipo `revisar` com a pergunta e o motivo. **Não** grave a resposta errada.
5. **Testes em `regras.test.ts`:**
   - lição genérica é rejeitada;
   - lição com `quando`/`faca` concretos vira o texto no formato certo;
   - a prioridade alta aparece primeiro no `blocoLicoes`;
   - lição sensível nunca vai ao Gemini (o teste que já existe continua).

## Pronto quando
- `pnpm.cmd test` passa (hoje são 88), com os testes novos dos itens 1 e 6.
- Typecheck limpo em `apps/desktop` e `packages/core`.
- `cargo check` limpo, se você mexer no Rust (não deveria precisar).
- **Não** aplique a migração 0028 nem publique as funções: o Claude faz isso na revisão.
  - Escreva a 0028 com `if not exists` e com os `check` como `constraint` nomeada.
  - Liste no commit as funções que mudaram (`ia_conversar`, `ia_tela` e `avisos_vigia`, se for o caso).
- Commit em português com `Co-authored-by: Cursor <cursoragent@cursor.com>`. **Não** rode o release.
