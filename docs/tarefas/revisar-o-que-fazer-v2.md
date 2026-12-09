# Revisão: O que fazer? v2

Feito no Cursor. Sem deploy e sem release.

## O que mudou

- `METODO` passou para `'2'`. Some a reserva (`reservaAlvo`, `disponivel`, `textoReserva`). A base do modo completo é só `{ saldo, disponivel }`, com `disponivel = max(0, saldo)`. Cartão de crédito continua fora do saldo.
- Ações e FIIs usam `possibilidades`: até 5, nota mínima 5, no máximo 2 por setor. Quem não compra 1 cota continua na lista, com `textoFalta`. A sobra (resto da divisão e o que não virou cota) vai para o Tesouro Selic.
- Tesouro: 1 Selic (vencimento mais próximo, nota ≥ 7) + até 4 IPCA+ espalhados, sem repetir ano. Sem IPCA+ de nota ≥ 7, o valor dessa classe vai para o Selic e as vagas mostram prefixados de nota ≥ 7. Mínimo só vem de `valor_minimo_cents`; se vier `null`, a tela diz "mínimo: veja na sua corretora".
- A análise do dia só é reaproveitada se a coluna `metodo` for `'2'`. Caso contrário, refaz e grava por cima no mesmo id.
- A tela do dono: card "Saldo em contas", divisão por classe e três seções (Tesouro Direto, FIIs, Ações). Critérios ficam fechados. Modo educativo (`simular`) não mudou.
- Cópias idênticas em `supabase/functions/investimentos/regras.ts` e `scripts/mercado/regras.ts`.

## Decisões tomadas sozinho

1. Sem título Selic de nota ≥ 7, a fatia Selic e as sobras não entram em outro título.
2. Sem IPCA+ de nota ≥ 7, os prefixados entram com parte 0, porque o valor já foi para o Selic. Se o título tiver mínimo, a regra do mínimo mostra a falta em cima dessa parte 0.
3. O aviso "o valor dessa classe ficou no Tesouro Selic" só é acrescentado quando a fatia IPCA é maior que zero.
4. Prazos do grupo de IPCA ou prefixado: um título usa "médio ou longo, conforme o vencimento"; o mais próximo fica médio; o mais distante, longo; os do meio usam o mesmo texto do IPCA.
5. No mesmo ano de vencimento fica o título de data mais cedo.
6. O Selic aparece mesmo com valor 0, se houver título de nota ≥ 7.
7. `textoFalta` e a frase "Nota abaixo de 7: entra para completar a lista de 5." passam por `limparTexto`, depois da frase do mínimo da fonte e antes do aviso de IPCA na Selic.
8. A frase "As possibilidades usam o saldo inteiro." usa a classe `inv-falta` (cor `--apagado`).

## Dúvidas

- Os prefixados que ocupam a vaga do IPCA ficam com parte 0. Se a intenção era dividir o valor de IPCA entre eles (em vez de mandar tudo para o Selic), o card está ao contrário.
- A próxima Action de mercado vai gravar `metodo = '2'` nas notas, porque a cópia de `regras.ts` carrega a constante. Os critérios de nota não mudaram.

## Publicar (Claude)

- Edge Function `investimentos`. Sem release do PC neste passo. O celular não foi mexido.
