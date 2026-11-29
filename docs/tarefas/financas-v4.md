# Ficha para o Cursor — finanças v4 (corrigir os erros do teste e acabamento)

Leia antes:
- `CLAUDE.md`;
- o código atual da aba: `abaFinancas.ts`, `modal.ts`, `bancos.ts`, `campoDinheiro.ts`, `graficos.ts` e `estilo.css` (`.fn-`);
- `packages/core/src/financas.ts` e `financasApi.ts`.

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile`. Tudo o que você baixar ou gerar fica em `D:\JARVIS`.** Se algo não fechar com o código, pare e escreva a dúvida no fim do commit.

**Já feito pelo Claude:**
- O erro `duplicate key ... fin_accounts_nome_idx` vinha do índice único, que era só `(dono, nome)` e chocava conta com cartão.
- A migração `0030` (aplicada) troca isso por `(dono, kind, nome)`.

## Regras que valem para TODO o app (não só Finanças)
- **R1. Menu ou popup nunca cobre o campo em que o dono digita.** A lista de sugestões abre **abaixo** do campo, ou acima se não couber, encostada nele, com a largura do campo e altura máxima de 240 px com rolagem.
  - Faça isso num componente único, `apps/desktop/src/menuFlutuante.ts`, com `posicionar(ancora, menu)` que mede a tela.
  - Use esse componente em todo menu do app: categoria, banco, moeda, parcelas e conta.
- **R2. Todo menu fecha:**
  - ao clicar fora;
  - com Esc;
  - ao escolher uma opção;
  - ao abrir outro menu;
  - ao fechar o modal.

  Use um único "gerente de menus" no `menuFlutuante.ts` (um menu aberto por vez, ouvindo `pointerdown` no `document`). Teste à mão cada um.
- **R3. Salvar nunca prende o dono:**
  - durante o salvamento, o botão fica desligado e mostra "Salvando…";
  - com sucesso, o modal fecha e aparece um toast "Conta salva";
  - com erro, o modal continua aberto, o botão volta ao normal e aparece uma frase humana em vermelho dentro do modal. **Nunca** mostre a mensagem crua do banco ("duplicate key…").
  - Crie a função `erroHumano(e)` com os casos: nome repetido vira `Você já tem uma conta com esse nome.`; sem rede vira `Sem conexão. Tente de novo.`; o resto vira `Não consegui salvar. Tente de novo.`. Ponha o detalhe técnico no `console`.
- **R4. Animação curta** (150–200 ms, `ease-out`) para abrir e fechar menu, modal e toast: opacidade com 4 px de deslocamento. Respeite `prefers-reduced-motion`.

## 1. Conta ≠ cartão (o app estava misturando)
- **Nomes:**
  - conta: o nome é o do banco (ex.: "Pagbank");
  - cartão: o nome é o apelido ou, sem apelido, `Cartão <Banco>` (ex.: "Cartão Pagbank").
  - O cartão antigo "Visa Pagbank" continua como está.
- **Separação em todo lugar:**
  - no card "Contas e cartões", as contas mostram **saldo**; os cartões mostram **fatura**, o % do limite e o vencimento;
  - nas somas do topo, o saldo total soma **só** contas e carteiras;
  - no menu "Conta/cartão" do lançamento, há dois grupos com título: "Contas" e "Cartões de crédito";
  - nos filtros da tabela, também dois grupos.
- **Testes:** `saldoTotal` ignora cartão; a fatura ignora conta.

## 2. Busca de banco
- Use o R1: a lista fica abaixo do campo, nunca por cima, com o logo, o nome e o destaque do trecho digitado.
- Setas e Enter escolhem.
- Ao escolher, o campo mostra o logo à esquerda, dentro do input, e o nome.

## 3. Logos nítidos
- O favicon de 64 px sai borrado e com o fundo cortado.
- **Troque a fonte:** para cada banco de `bancos.ts`, baixe **uma vez** o logo oficial em SVG ou PNG de 128 px ou mais.
  - Ordem de tentativa: o `apple-touch-icon` do site oficial (`https://<dominio>/apple-touch-icon.png`) e, se não houver, o favicon do Google com `sz=128`.
  - Salve em `apps/desktop/src/assets/bancos/<id>.png`, que vai junto com o app. **Não** baixe em tempo de execução.
  - Faça isso por um script em `scripts/baixar-logos-bancos.mjs`, rodado uma vez dentro de `D:\JARVIS`, e confira cada arquivo de olho.
  - Banco sem logo bom fica com o círculo da inicial na cor do banco.
  - Anote no commit quais ficaram sem logo.
- **Exibição:**
  - o logo fica em um quadrado de 36 px com fundo branco, `border-radius` de 10 px e `padding` de 4 px;
  - use `object-fit: contain`, para o logo nunca ser cortado;
  - use `image-rendering: auto`.
  - Na bandeira do cartão (Visa e outras), use o SVG dentro de uma pílula branca de 34×22 com borda.
- Isso tira o `localStorage` de logos e **não grava nada no C:**.

## 4. Linha do cartão menor
- No card "Contas e cartões", a linha do cartão usa uma fonte 1 a 2 px menor que a da conta: nome em 13 px, status em 11 px, valor em 13 px.
- Ela cabe na mesma altura da linha da conta, 52 px.

## 5. Conta fixa: início e fim, com calendário
- Migração `0031_fixa_inicio.sql`: `fin_recurring.starts_on date` (com o padrão da data de criação para as que já existem).
- **Formulário de conta fixa:** descrição, valor, categoria, conta, **Primeiro vencimento** (data), **Repetir** (mensal) e **Termina** (Nunca / Depois de N parcelas / Em uma data).
- A regra (função pura `ocorrencias(fixa, de, ate)` em `financas.ts`, com testes):
  - não há vencimento antes de `starts_on`;
  - há N ocorrências a partir do primeiro vencimento;
  - nada depois de `ends_on`.
  - **Caso do dono:** criada em 28/11, com primeiro vencimento em 25/12 e 6 parcelas de 2.500. Ela **não** aparece em novembro e aparece de dezembro a maio.
- Corrija a fixa do dono que já existe: se `starts_on` for nulo e o dia de vencimento do mês de criação já passou, ou é o mesmo da criação, o primeiro vencimento vai para o mês seguinte.
  - Escreva o `update` na migração 0031, só para linhas com `total_installments` preenchido e `starts_on` nulo.
  - Mostre o SQL no commit.
- **Mini calendário** (componente `calendario.ts`, sem biblioteca):
  - abre abaixo do campo (R1);
  - mostra o mês com setas ‹ ›, os dias em grade de 7 colunas, o dia de hoje com um anel e o escolhido em ciano;
  - tem o atalho "Hoje" e fecha ao escolher (R2);
  - o campo mostra `25/12/2026`.
  - Use o calendário em **toda** data da aba: lançar, fixa e o fecha/vence do cartão.
  - No cartão, "Fecha dia" e "Vence dia" são só dias (1–31): use uma grade simples de 31 dias, no mesmo estilo.

## 6. Lançar: parcelas no lugar de "Parcelado?" e "Já pago"
- **Remova** o "Já pago" e o "Parcelado?".
- **Campo "Parcelas":**
  - menu vertical (R1/R2), já preenchido com `1x · à vista`;
  - opções de `1x` a `48x`, cada uma com o valor da parcela calculado ao lado (ex.: `3x de R$ 400,00`).
- **Só** com 2x ou mais, aparece o campo "Valor de cada parcela", já preenchido com o total ÷ N (com as regras de arredondamento que já existem em `financas.ts`).
  - Se o dono mudar a parcela, o total se ajusta e o contrário também.
  - Com 1x, esse campo some.
- Parcelas só existem para cartão. Se a conta escolhida não for cartão, o campo Parcelas fica escondido e vale 1x.
- O lançamento em conta já entra como pago. Com data futura, vira "agendado" e aparece em "A vencer". Isso sai da data; o dono não marca nada.

## 7. Melhorias de acabamento
Estas são originais, inspiradas no que apps de finanças costumam ter:
1. **Orçamento por categoria:**
   - em cada categoria de despesa, o dono pode pôr um limite mensal (coluna `fin_categories.monthly_budget_cents`, na migração 0031);
   - a rosca ganha, ao lado, barras "gasto / orçamento" por categoria, em âmbar acima de 80% e em vermelho acima de 100%;
   - na conversa: "põe orçamento de 800 em Mercado".
2. **Resumo do mês em uma frase** no topo, texto pronto, sem IA:
   - `Você gastou R$ 3.200 em novembro, 12% a menos que outubro. Maior gasto: Mercado.`
3. **Busca rápida** na tabela de lançamentos (já existe): também acha pelo valor ("45" acha 45,00).
4. **Estado vazio** de cada card com ícone e uma ação ("Adicione sua primeira conta" → abre o modal).
5. **Toast de desfazer** depois de apagar um lançamento: "Lançamento apagado · Desfazer", por 6 s, usando o recibo que já existe.

## Testes e conferência
- **Testes novos:**
  - `ocorrencias` (o caso do dono, sem fim, terminada);
  - `saldoTotal` sem cartão;
  - `erroHumano`;
  - as parcelas (total ↔ parcela).
- **Conferência à mão:** abra o app (`pnpm desktop`) **logado** e faça o roteiro abaixo. Escreva no commit o resultado de cada passo. Se não conseguir logar, escreva isso e **não** marque como testado.
  1. Criar a conta Pagbank com o cartão Pagbank já existente: salva, fecha e mostra o toast.
  2. Criar de novo a mesma conta: mensagem humana e o modal continua utilizável.
  3. Digitar "rec" no banco: a lista fica abaixo do campo, e escolher RecargaPay mostra o logo.
  4. Abrir o menu de categoria e clicar fora: fecha.
  5. Abrir o menu de parcelas, escolher 3x: aparece o valor da parcela; voltar a 1x: some.
  6. Criar a fixa de 6x com primeiro vencimento em 25/12: ela não aparece em "A vencer" agora (novembro).
  7. Ver o tema claro e o escuro.
- `pnpm.cmd test` passa (hoje são 97). Typecheck limpo.
- **Não** aplique a 0031 nem publique: o Claude faz isso. Liste as funções que mudaram.
- Commit em português com `Co-authored-by: Cursor <cursoragent@cursor.com>`. Sem release.
