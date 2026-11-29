# Ficha para o Cursor — finanças v5 (saldo certo, cor do cartão, logos legíveis, extrato e limpeza)

Leia antes:
- `CLAUDE.md`;
- `apps/desktop/src/abaFinancas.ts`, `bancos.ts`, `graficos.ts`, `estilo.css`;
- `packages/core/src/financas.ts`, `financasApi.ts`;
- `supabase/functions/ia_conversar/financas.ts`;
- as cópias `financas_regras.ts`, que têm teste de cópia idêntica.

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile`. Tudo o que você gerar fica em `D:\JARVIS`.** Se algo não fechar com o código, pare e escreva a dúvida no fim do commit.

## 1. BUG GRAVE: saldo da conta contando o extrato duas vezes
**Causa, conferida pelo Claude nos dados do dono (os números reais NÃO vão para o repositório, que é público):**
- O dono criou a conta informando o "Saldo atual" de hoje.
- Depois ele lançou o extrato do mês, com dezenas de lançamentos datados de antes do dia em que informou o saldo.
- O app soma `saldo inicial + todos os lançamentos`, e o extrato entra **duas vezes**: o saldo digitado já era o saldo depois desses lançamentos.

**Regra nova (definitiva):**
- O saldo digitado vale **em uma data**. Migração `0032_saldo_em.sql`:
  - `fin_accounts.balance_on date` (o dia a que o saldo digitado se refere);
  - nas linhas que já existem, preencha com `(created_at at time zone 'America/Sao_Paulo')::date`.
- **Saldo da conta em uma data D:**
  - `saldo(D) = opening_balance + Σ receitas − Σ despesas`, considerando só os lançamentos pagos com `balance_on < occurred_on <= D`;
  - um lançamento com `occurred_on <= balance_on` **não** muda o saldo (ele já estava incluído no saldo digitado), mas aparece no extrato normalmente.
  - Implemente `saldoConta(conta, lancamentos, ate)` em `financas.ts` e use-o em **todos** os lugares que mostram saldo de conta (card, somas do topo, conversa `financas_ver_saldos`).
  - Apague as outras somas paralelas de saldo e anote no commit onde estavam.
- **Formulário da conta:**
  - o campo "Saldo atual" ganha, logo abaixo, a linha em cinza `em 28/11/2026` com um botão para trocar a data (o mini calendário);
  - ao editar o saldo, `balance_on` vira hoje, a não ser que o dono escolha outra data.
- **Cartão:** a fatura em aberto informada também vale em `balance_on`. Lançamentos do cartão com data até `balance_on` já estão dentro dela.
  - Use a mesma regra em `dividaCartao`.
  - **Receita lançada no cartão** (estorno ou crédito) **reduz** a dívida.
- **Testes** (dados inventados; **nunca** use os valores reais do dono no repositório):
  - conta com saldo de 100,00 em 28/11 e 20 lançamentos entre 01 e 27/11 (receitas de 3.000,00 e despesas de 1.200,00, somadas): `saldoConta(…, '2026-11-28') = 10000`;
  - o mesmo, mais uma despesa de 10,00 em 29/11: o saldo em 29/11 é `9000`;
  - uma despesa de 5,00 em 28/11, o mesmo dia do saldo: não muda o saldo (`10000`);
  - cartão com limite de 500,00, fatura em aberto de 300,00 em 28/11 e uma receita de 8,00 em 01/11: a dívida é 300,00 (a receita é anterior) e o disponível é 200,00;
  - o mesmo, com uma receita de 8,00 em 30/11: a dívida é 292,00.
- **Topo da aba:**
  - "Saldo em contas" = a soma de `saldoConta` só das contas e carteiras;
  - abaixo, em cinza: `Limite disponível nos cartões: R$ …`;
  - **não** some limite com saldo num número só.

## 2. Cor do cartão (sumiu de novo — "definitivamente")
- O cartão do dono tem a cor salva no banco (`#1c1c1e`, "Preto fosco"), mas a tela não usa essa cor.
- **Ache onde a cor se perde** e escreva a causa no commit. Suspeitas:
  - o `select` de `fin_accounts` no core não traz `color`;
  - ou o CSS sobrescreve com uma cor fixa;
  - ou `gradienteDoCartao` não é chamado na linha do cartão.
- A cor vale em **três** lugares:
  - o mini cartão do card "Contas e cartões", em 32×22, com o gradiente da cor e a bandeira em cima;
  - o cartão grande;
  - a bolinha do cartão nos menus.
- Teste com o DOM (`happy-dom`/`jsdom`, se o projeto já tiver; se não tiver, extraia o HTML do mini cartão para uma função pura `htmlMiniCartao(conta)` e teste a string): a cor `#1c1c1e` aparece no `style` do mini cartão.
- A paleta de 10 cores deve ser **visível no escuro**. "Preto fosco" ganha uma borda clara de 1 px, para não sumir no fundo.

## 3. Logos legíveis e em alta definição
O ícone de app do PagBank (verde, com o nome pequeno) fica ilegível em 36 px.

**Regra:** o logo é o **símbolo** do banco, sem o nome escrito pequeno, porque o nome já aparece ao lado.
- Para cada banco de `bancos.ts`, troque por um **SVG** do símbolo, quando houver um com licença livre:
  - o pacote `simple-icons` (CC0) tem Nubank, Itaú, Bradesco, Santander, Banco do Brasil, Mercado Pago, PicPay, Inter, C6 e outros;
  - copie só os SVGs usados para `apps/desktop/src/assets/bancos/<id>.svg`, pintados na cor oficial (o `simple-icons` traz o hex);
  - anote a fonte e a licença no commit.
- Para os que não existem no `simple-icons` (PagBank, RecargaPay, Will, Agibank e outros), mantenha o PNG atual **só se for legível em 36 px**.
  - Confira de olho cada um num print de 36 px e liste no commit.
  - Ilegível: use o círculo com a **sigla de 2 letras** (ex.: "PB") na cor do banco, em fonte de 14 px e peso 700.
  - **Exceção:** o RecargaPay ficou ótimo. Não mexa nele.
- O carregamento prefere `.svg`, depois `.png`, depois o círculo.
- Quadrado de 36 px, fundo branco, raio de 10 px, `object-fit: contain` e `padding` de 5 px para SVG.

## 4. Lançar: tirar o segundo campo de valor
- O campo `R$ 0,00` embaixo da data (imagem 2 do dono) é o "valor de cada parcela", que apareceu sem parcelas escolhidas e até em receita.
- **Remova esse campo completamente.** As parcelas ficam só no menu "1x · à vista / 2x de R$ … / …": o valor da parcela aparece **no texto da opção** e não tem campo separado.
- O menu de parcelas só aparece com **despesa** e **cartão** juntos. Em receita, ou com conta, ele some.
- Confira no app: receita sem nenhum campo de parcela; despesa em conta também; despesa em cartão com o menu de parcelas, sem campo extra.

## 5. "Extrato"
- O título "Lançamentos do mês" vira **"Extrato"**.
- **Remova** os ícones de círculo com a inicial da categoria em cada linha. A linha fica com a descrição, a conta (com o logo pequeno, que pode ficar) e o valor.
- **Remova** o botão de marcar como pago / voltar para a pagar (o círculo à direita), junto com o código dele no extrato. O `marcarPago` continua existindo só para as contas fixas em "A vencer".
- O cabeçalho do dia continua: `dom 01` vira `01/11 · domingo`, com o total do dia à direita.

## 6. Categorias sem orçamento
- **Remova o orçamento por categoria inteiro:**
  - a coluna fica no banco, sem uso;
  - remova o botão "orçamento", as barras de gasto/orçamento, o texto da conversa ("põe orçamento") e os testes do orçamento.
- **Legenda da rosca:**
  - linha 1: a bolinha da cor e o nome da categoria, lado a lado;
  - linha 2: o valor e a porcentagem, centralizados embaixo, em cinza menor (`R$ 99,90 · 51%`).
  - Nada colado: hoje aparece "AssinaturasR$ 99,90". Ponha espaço e quebra de linha certos.

## Pronto quando
- `pnpm.cmd test` passa (hoje são 101, menos os do orçamento, mais os novos do item 1 e do 2).
- Typecheck limpo.
- **Não** aplique a 0032 nem publique: o Claude faz isso. Funções que mudam: `ia_conversar` e as cópias das regras (`avisos_vigia`).
- **Roteiro no app logado**, com o resultado de cada passo escrito no commit. Se não conseguir logar, diga isso e não marque como testado:
  1. A conta PagBank mostra o mesmo saldo que o dono digitou (o dono confere o valor).
  2. O topo mostra "Saldo em contas" (só as contas) e, separado, o limite disponível.
  3. O mini cartão Visa Pagbank aparece em preto fosco.
  4. O logo do PagBank está legível.
  5. Receita sem campo de parcela.
  6. O extrato sem ícones e sem o botão de pago.
  7. A legenda da rosca com o nome ao lado da bolinha.
- Commit em português com `Co-authored-by: Cursor <cursoragent@cursor.com>`. Sem release.
