# Ficha para o Cursor: investimentos, dados que faltam (FIIs e ações)

Leia antes:
- `CLAUDE.md`;
- `docs/investimentos.md` (critérios);
- `scripts/mercado/atualizar.ts`, `scripts/mercado/universo.json`, `scripts/mercado/regras.ts`.

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile` nem em `src-tauri`. Tudo o que você gerar fica em `D:\JARVIS`; downloads de teste vão para `D:\Temp`, nunca para o C:.** Se algo não fechar com o código ou com os arquivos da CVM, pare e escreva a dúvida no fim do commit.

## O problema (medido pelo Claude na rodada de 2026-12-08)

A Action roda, mas as notas saem baixas porque faltam dados: o critério sem dado conta como "não cumpre".

| Classe | Critério | Sem dado |
|---|---|---|
| Ações | 1 a 5 (balanços da CVM) | 34 a 46 de 96: os 36 sem CNPJ no `universo.json` |
| Ações | 8 P/VP, 9 DY, 10 anos de bolsa | **96 de 96** (o plano grátis da brapi não traz `priceToBook` nem `dividendYield`) |
| FIIs | 1, 2, 5, 6, 7, 8 | 40 a 50 de 50 (só 10 FIIs têm CNPJ; DY e P/VP nunca chegam) |

Resultado: 0 de 50 FIIs e 3 de 96 ações com nota 7 ou mais.

## Regras

1. **Nenhum CNPJ digitado à mão.** O casamento ticker ↔ CNPJ sai sempre dos arquivos da CVM, pelas regras abaixo. Depois disso, apague o campo `cnpj` do `universo.json`.
2. Leia toda coluna da CVM **pelo nome no cabeçalho**, sem acento e em minúsculas, nunca pela posição. Se uma coluna citada aqui não existir no arquivo, **não invente outra**: deixe o dado `null` e escreva a dúvida no commit, com a lista de colunas que o arquivo tem.
3. Continue gravando só pelo `gravar()` (lote sem chave repetida e com as mesmas chaves em todas as linhas).
4. O log da Action só mostra contagens. Nunca chaves ou valores por ativo.
5. Não mude os critérios nem os limites de `regras.ts` (cópia idêntica com teste). Esta ficha só traz dados.

## 1. Ações: ticker ↔ CNPJ e anos de bolsa (FCA)

- Arquivo: `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_{ANO}.zip` (o ano atual; se falhar, o anterior).
- Dentro dele, o CSV `fca_cia_aberta_valor_mobiliario_{ANO}.csv` tem o código de negociação (coluna com `codigo_negociacao`), o CNPJ (`cnpj_companhia`) e a data de início da listagem (`data_inicio_listagem`, se existir).
- Monte o mapa `ticker → { cnpj, inicio }` e use-o para todas as ações do universo.
- `anos_bolsa` = anos entre `inicio` e hoje. Sem a data: `null`.

## 2. Ações: P/VP e DY calculados pela CVM

Use os mesmos zips de DFP e ITR que o script já baixa.
- **Patrimônio líquido:** a conta `2.03` do balanço passivo consolidado (`BPP_con`), no último período. Se a empresa não tiver consolidado, use o individual (`BPP_ind`).
- **Ações em circulação:** o CSV de composição de capital do ITR mais recente (`..._composicao_capital_...`): quantidade total de ações menos as de tesouraria.
- `pvp = preço / (PL / ações)`. Se o PL for ≤ 0 ou faltarem ações: `null`.
- **DY 12m:** a soma de dividendos e JCP pagos nos últimos 4 trimestres, tirada da DFC (fluxo de caixa, linhas de financiamento cuja descrição contenha "dividendo" ou "juros sobre capital", em valor absoluto), dividida por `preço × ações`, em %.
  - Se a DFC não separar esses valores, `null`.
- O que vier da brapi continua valendo quando não for `null`. O cálculo pela CVM só preenche o que faltar.

## 3. FIIs: ticker ↔ CNPJ, DY, P/VP e o resto (informe mensal)

- No zip `inf_mensal_fii_{ANO}.zip` que o script já baixa, o CSV `..._geral_...` tem o código ISIN do fundo (coluna com `isin`). O ISIN de um FII é `BR` + as 4 letras do ticker + `CTF` + 3 dígitos (ex.: o ticker `ABCD11` casa com `BRABCDCTF000`).
- Case pelo prefixo `BR` + as 4 letras. Se duas classes casarem, use a de maior patrimônio e anote no log ("N FIIs com mais de um ISIN").
- Do mesmo zip, no mês mais recente de cada CNPJ:
  - `pl_cents`: patrimônio líquido (arquivo `..._complemento_...`, coluna com `patrimonio_liquido`);
  - `cotistas`: total de cotistas (coluna com `total_numero_cotistas` ou `numero_cotistas`);
  - **valor patrimonial da cota**: coluna com `valor_patrimonial_cotas`. Então `pvp = preço / valor patrimonial da cota`;
  - **DY 12m**: a soma da coluna com `dividend_yield_mes` (em %) nos últimos 12 meses. Com menos de 12 meses no arquivo: `null`;
  - `rendimentos_12m`: verdadeiro se o DY do mês for > 0 em todos os 12 meses;
  - `anos_existencia`: a partir da data de funcionamento (coluna com `data_funcionamento`) do arquivo geral.
- Imóveis e calote, critério 7: **não procure em outro arquivo nesta ficha.** Eles continuam `null`, e o critério fica "sem dado".
- Baixe também o zip do ano anterior quando o atual tiver menos de 12 meses, para fechar os 12 meses.

## 4. Testes (`scripts/mercado/atualizar.test.ts`, incluído no `test` do `package.json`)

Exporte as funções puras de leitura e teste cada uma com CSVs pequenos **inventados** (3 a 5 linhas, separador `;`, cabeçalho com acento e maiúsculas para provar a normalização):
- `mapaTickerCnpj(csv)`: duas ações da mesma empresa (ON e PN) dão o mesmo CNPJ;
- `pvpAcao(preco, pl, acoes)`: PL negativo → `null`;
- `dyAcao(...)`: soma 4 trimestres e ignora o sinal negativo da DFC;
- `casarIsin('ABCD11', isins)`: `BRABCDCTF000` casa, `BRABCECTF000` não;
- `dyFii(meses)`: 12 meses de 0,8 → 9,6; 11 meses → `null`;
- coluna ausente → `null` (regra 2).

## 5. Entrega

- `pnpm test` passando.
- `node --experimental-strip-types --check scripts/mercado/atualizar.ts` sem erro.
- Um commit só: `Mercado: CNPJ, P/VP, DY e anos de bolsa pela CVM (ações e FIIs)`. No fim da mensagem, a lista das dúvidas, incluindo as colunas que não existiam.
- **Não rode a Action nem publique nada.** O Claude dispara e mede de novo.
