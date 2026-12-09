# Ficha para o Cursor: "O que fazer?" v2 (sem reserva, ativos específicos com qualquer saldo)

Desenho aprovado pelo dono em 2026-12-09. **Implemente tudo; não edite esta ficha.** Dúvida que não impeça seguir: decida pelo mais simples que respeite as regras e anote em `docs/tarefas/revisar-o-que-fazer-v2.md`.

## O que muda (decisões do dono)

1. **Não existe mais reserva de emergência.** Some o cálculo, o card "Reserva", a linha "− reserva que falta" e o texto "Faltam R$ … para a reserva".
2. **Base = saldo inteiro em contas.** Nada é descontado (nem faturas, nem contas a vencer). Saldo negativo vira 0.
3. **Sempre há sugestões**, mesmo com R$ 1 ou R$ 0: a página **nunca** mostra "Não há valor disponível…".
4. **5 ativos específicos por classe**: 5 de Tesouro, 5 FIIs, 5 ações, cada um com ticker, nome, nota, preço de 1 cota e quanto da base cabe nele.
5. **Quando o valor não compra 1 cota**, o ativo aparece mesmo assim, com "1 cota = R$ X" e "faltam R$ Y". O que não virou cota volta para o Tesouro Selic.

Isso vale só para o **modo completo (dono)**. O modo educativo (outros usuários) **não muda**.

## Regras de segurança (o Claude confere uma por uma na revisão)

1. **Palavras proibidas** continuam valendo em todo texto novo (lista `PROIBIDAS` em `investimentos.ts`): nada de "compre", "invista", "recomendamos", "aplique" etc. Use "possibilidade", "cabe", "faltam".
2. **Modo completo continua só para o dono** (`ehDono` em `analisar`, 403 para os outros). Não mexa no modo educativo nem em `simular` da Edge Function.
3. **Groq só, nunca Gemini**, para os motivos (dados do dono são sensíveis). Não aumente o limite de 40 s: com 15 ativos, os que passarem do tempo usam `textoPronto`.
4. **Nenhum valor mínimo do Tesouro escrito no código.** Use só `valor_minimo_cents` da fonte; se vier `null`, mostre "mínimo: veja na sua corretora".
5. **Testes só com números inventados.** Nada do saldo real do dono no repositório.
6. **Cópias idênticas:** `packages/core/src/investimentos.ts` é copiado para `supabase/functions/investimentos/regras.ts` e `scripts/mercado/regras.ts` (o teste `investimentos.test.ts` confere o corpo). Edite o core e copie para os dois, só ajustando a linha de import do topo como já está hoje.
7. **Sem deploy e sem release.** Quem publica é o Claude.

## 1. Regras puras: `packages/core/src/investimentos.ts`

1. `METODO` passa de `'1'` para `'2'`.
2. **Apague** `reservaAlvo`, `disponivel` e `textoReserva`.
3. **Novo** `export const NOTA_BOA = 7;` e `export const NOTA_MINIMA = 5;`.
4. **Substitua `escolher` por `possibilidades`**:

```ts
export interface Possibilidade extends AtivoNota {
  preco_cents: number;   // preço de 1 cota
  parte_cents: number;   // pedaço da classe reservado para este ativo
  cotas: number;         // cotas inteiras que cabem na parte (pode ser 0)
  valor_cents: number;   // cotas × preço
  falta_cents: number;   // se cotas = 0: preço − parte; senão 0
}

/** Até `quantos` ativos da classe, nota ≥ NOTA_MINIMA, no máximo 2 por setor. Sempre devolve a lista, mesmo com valor 0. */
export function possibilidades(
  notas: AtivoNota[],
  classe: 'acao' | 'fii',
  valorClasse: number,
  precos: Record<string, number>,
  quantos = 5,
): { ativos: Possibilidade[]; sobra_cents: number }
```

   Regras:
   - candidatos: `classe` igual, preço > 0, `nota >= NOTA_MINIMA`; ordem nota desc, depois ticker (`localeCompare(…, 'pt-BR')`);
   - no máximo 2 por setor (setor vazio = `'outros'`), até `quantos`;
   - `parte_cents = Math.floor(valor / ativos.length)` para cada um (valor negativo vira 0);
   - `cotas = Math.floor(parte / preco)`, `valor_cents = cotas * preco`, `falta_cents = cotas === 0 ? preco - parte : 0`;
   - `sobra_cents = valor − Σ valor_cents` (inclui o resto da divisão e as partes que não viraram cota);
   - lista vazia só se não houver nenhum candidato; aí `sobra_cents = valor`.
5. `AtivoCarteira` ganha `preco_cents: number | null`, `parte_cents: number`, `falta_cents: number`, `minimo_cents: number | null`. `classe` passa a ser `'tesouro' | 'fii' | 'acao'`.
6. `BaseAnalise` vira só `{ saldo: number; disponivel: number }` (disponivel = `Math.max(0, saldo)`).
7. `AnaliseCompleta`: tire `reserva_motivo`; acrescente `metodo: string`.
8. Novo texto pronto para o card que não cabe: `export function textoFalta(precoCents: number, faltaCents: number): string` → `"1 cota custa ${reais(preco)}. Faltam ${reais(falta)} para a primeira."`. Precisa passar por `limparTexto` sem mudar.
9. Copie o arquivo para os dois lugares da regra 6.

## 2. Edge Function `supabase/functions/investimentos/index.ts` (ação `analisar`)

1. `lerBase` devolve `{ saldo, disponivel: Math.max(0, saldo) }`. Some o cálculo de faturas, a vencer, série e reserva (tire os imports que ficarem sem uso: `aVencer`, `serieMeses`, `dividaCartao`, `fixaDe`, `somarDias` etc., só se não forem usados em outro lugar). Cartão de crédito não entra no saldo (como hoje).
2. Cache do dia: só reaproveite `invest_analyses` de hoje se a coluna `metodo` for igual a `METODO`. Senão, refaça e grave por cima (update no mesmo id).
3. `fatias = simular(base.disponivel, perfil)` (igual hoje).
4. Ações e FIIs: `possibilidades(notasAcao, 'acao', valorDe('acao'), precos)` e o mesmo para `'fii'`. As duas `sobra_cents` vão para o Tesouro Selic.
5. **Tesouro (5 títulos):**
   - Selic: o título de nota ≥ `NOTA_BOA` com vencimento mais próximo recebe `valorDe('selic')` + sobras de ações e FIIs;
   - IPCA+: até 4 títulos de nota ≥ `NOTA_BOA`, escolhidos com vencimentos espalhados (o mais próximo, o mais distante e os do meio, sem repetir ano de vencimento), dividindo `valorDe('ipca')` por igual (resto no primeiro);
   - sem IPCA+ de nota ≥ 7: o valor de IPCA vai para o Selic com `textoIpcaNaSelic()` no motivo (como hoje), e as vagas vão para prefixados de nota ≥ 7;
   - menos de 5 títulos disponíveis: mostre os que houver.
   - `minimo_cents` = `valor_minimo_cents` do dia (ou `null`). Se `minimo_cents` existir e `parte < minimo_cents`: `valor_cents = 0` e `falta_cents = minimo_cents − parte`. Se for `null`: `valor_cents = parte`, `falta_cents = 0`.
   - `preco_cents` do título = `preco_cents` do indicador, se houver; senão `null`.
6. Ordem de `ativos` na resposta: os do Tesouro, depois FIIs, depois ações; em cada classe, a ordem de `possibilidades`/a da regra 5.
7. Motivos: mesma lógica de hoje (reaproveita por assinatura, Groq com limite de 40 s, depois `textoPronto`). Para ativo com `cotas === 0` e `falta_cents > 0`, junte `textoFalta(preco, falta)` ao fim do motivo (igual ao `extra` de hoje). Para nota abaixo de `NOTA_BOA`, junte "Nota abaixo de 7: entra para completar a lista de 5.".
8. Resposta: `{ modo: 'completo', dia, data_dados, perfil, base, divisao: fatias, ativos, metodo: METODO }`.

## 3. Tela `apps/desktop/src/abaInvestimentos.ts` (só `desenharCompleto` e `htmlAtivo`)

1. Card "Base": uma linha **"Saldo em contas"** com o valor e, abaixo, em texto apagado: "As possibilidades usam o saldo inteiro." Some as linhas a vencer, faturas, reserva e "Disponível".
2. Some o card "Reserva" e o aviso `inv-aviso` de "Não há valor disponível…".
3. Mantém "Divisão por classe".
4. Depois, três seções com título (`h3.inv-secao`): **"Tesouro Direto"**, **"FIIs"**, **"Ações"**, cada uma com os cards da classe na ordem da resposta.
5. Card do ativo (`htmlAtivo`):
   - topo: ticker em negrito, nome, nota `n/max`; se `nota < 7`, um selo pequeno "abaixo de 7";
   - linha de preço: ações/FIIs "1 cota = R$ X"; Tesouro: "mínimo: R$ X" ou "mínimo: veja na sua corretora";
   - linha "Cabe": se `cotas > 0` → "Cabe: N cota(s) · R$ valor"; Tesouro com `valor_cents > 0` → "Cabe: R$ valor"; se `falta_cents > 0` → "Ainda não cabe: faltam R$ falta" (classe `inv-falta`, cor `--apagado`, sem vermelho);
   - prazo e motivo como hoje;
   - os critérios ✓/✗ ficam dentro de `<details class="inv-crit"><summary>Critérios (n/max)</summary>…</details>`, fechados, para o card não ficar enorme.
6. CSS em `estilo.css` só para `.inv-secao`, `.inv-falta`, `.inv-selo` e `.inv-crit`, usando as variáveis que já existem. **Sem animação nova.**

## 4. Testes (`packages/core/src/investimentos.test.ts`)

Apague os testes de `disponivel`, `reserva` e `escolher` e crie:
1. `possibilidades`: com 8 ações inventadas (notas 10, 9, 9, 8, 7, 6, 5, 4; três do mesmo setor), devolve 5, em ordem de nota, sem a nota 4 e com no máximo 2 do mesmo setor.
2. `possibilidades` com valor 511 (R$ 5,11) e preços de 3.000: todos com `cotas = 0`, `falta_cents = 3000 − parte`, e `sobra_cents = 511`.
3. `possibilidades` com valor 0: devolve a lista mesmo assim (5 itens), todos com `parte_cents = 0`.
4. `possibilidades` com valor grande: `Σ valor_cents + sobra_cents === valor`.
5. FIIs com só 3 de nota ≥ 7 e outros de nota 6 e 5: completa até 5 com os de nota mais alta abaixo de 7.
6. `textoFalta` passa por `limparTexto` sem mudar e não contém palavra de `PROIBIDAS`.
7. O teste de cópia idêntica dos três arquivos continua passando.

## 5. Documento

Em `docs/investimentos.md`: troque a seção "Quanto está disponível (só o dono)" por "Base: saldo inteiro em contas, sem descontos; sempre há possibilidades" e a seção "Escolha dos ativos (dono)" pelas regras de `possibilidades` e do Tesouro (5 por classe, nota mínima 5, selo abaixo de 7, falta para 1 cota). Some a linha da reserva.

## Ao terminar

- `pnpm test` e `pnpm -r typecheck` passando.
- Um commit em português terminando em "Feito no Cursor".
- **Sem deploy e sem release.**
- Anote em `docs/tarefas/revisar-o-que-fazer-v2.md` o que mudou, decisões tomadas sozinho e dúvidas.
