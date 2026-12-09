# "O que fazer?": análise de investimentos (desenho, 2026-12-08)

Pedido do dono: o JARVIS analisa o dinheiro disponível e mostra possibilidades em Tesouro, FIIs e ações, no estilo de uma casa de análise, com o motivo de cada uma. A análise é atualizada todo dia.

## Decisões do dono (2026-12-08)

1. Botão pequeno **"O que fazer?"** no canto superior direito do card **Saldo em contas** (aba Finanças). Ele abre uma página própria.
2. Saída em **carteira + motivos**: quanto vai para cada classe e para cada ativo, e por quê.
3. Perfil pelo **questionário** na própria página, que pode ser refeito.
4. **Dono:** versão completa, com o saldo real como base.
5. **Outros usuários:** modo educativo. Nada se baseia no saldo real: há um campo de simulação com um valor fictício digitado à mão.
6. O texto nunca usa "compre", "invista" ou "recomendamos". A página fala em **possibilidades**.
7. Termos de uso em `TERMOS-DE-USO.md`.

## Por que o modo dos outros é diferente (registro)

- A Resolução CVM 20 trata como análise qualquer opinião ou recomendação sobre um ativo específico divulgada a terceiros.
- Quando a sugestão é montada com o dinheiro de cada pessoa, ela se aproxima da consultoria (Resolução CVM 19).
- Fazer essas atividades sem registro pode ser crime (Lei 6.385, art. 27-E). O que conta é o que a ferramenta faz, não as palavras escolhidas.
- Por isso, para os outros usuários:
  - a simulação divide o valor fictício **só por classe** (Tesouro Selic, IPCA+, FIIs, ações);
  - os ativos aparecem como uma lista dos que **cumprem os critérios públicos do método**, com o placar (ex.: 8/10) e a explicação de cada indicador;
  - **nunca** aparece um valor por ativo;
  - a IA não escreve texto para eles (também para não gastar a cota do dono). Os textos são modelos prontos.
- O modo completo é uso pessoal do dono, na conta dele. **Abrir esse modo para outra conta exige registro na CVM ou um parceiro registrado.**
- Antes de abrir para o público, vale a opinião de um advogado.

## Fontes de dados (todas grátis)

| Dado | Fonte | Observação |
|---|---|---|
| Selic, CDI, IPCA | Banco Central, SGS (séries 432, 12, 433) | API pública |
| Expectativas (Focus) | Banco Central, Olinda | IPCA e Selic esperados |
| Tesouro Direto | Tesouro Transparente, CSV de preços e taxas | arquivo grande: baixado na GitHub Action, guarda só o último dia |
| Cotações de ações e FIIs | brapi.dev, plano grátis | 15.000 chamadas/mês, 1 ativo por chamada, atraso de ~30 min, fundamentos "básicos" |
| Balanços (lucro, ROE, dívida, margens) | CVM dados abertos, DFP e ITR | zip por ano; processado na GitHub Action |
| FIIs (patrimônio, DY, cotistas) | CVM dados abertos, informe mensal de FII | zip por ano |

- Conta da brapi: ~150 ativos × 22 pregões ≈ 3.300 chamadas/mês, bem abaixo das 15.000.
- O universo é fechado: as ~100 ações e os ~50 FIIs mais negociados, revistos uma vez por mês. Nada de varrer a bolsa inteira.
- A chave da brapi fica no GitHub (secret `BRAPI_TOKEN`), nunca no app.

## Onde roda

- **GitHub Action `mercado-diario.yml`** (o repositório é público, então os minutos são grátis), de segunda a sexta às 21:00 (Brasília):
  1. baixa Banco Central, Tesouro e cotações;
  2. às segundas, baixa também os zips da CVM;
  3. calcula os indicadores e as notas (regras puras em TypeScript, com teste);
  4. grava nas tabelas `mercado_*` pelo `service_role`.
- O trabalho pesado não fica na Edge Function: os zips da CVM passam do limite de memória dela.
- **Edge Function `investimentos`** (com JWT):
  - `simular` (qualquer usuário): recebe o valor fictício e o perfil e devolve a divisão por classe e a lista dos ativos que cumprem os critérios. Não lê nenhum dado financeiro do usuário.
  - `analisar` (só o dono): lê o saldo, os vencimentos e as faturas do dono e devolve a carteira completa com valores por ativo e os motivos. Grava em `invest_analyses`.
  - O dono é reconhecido pelo secret `JARVIS_DONO_ID`, comparado no servidor. Qualquer outra conta recebe 403 em `analisar`.

## Banco (migração 0036)

- **Exceção às regras do banco, a aprovar:** as tabelas `mercado_*` são dados públicos de mercado, sem dono. Elas não têm `user_id`: qualquer usuário logado lê, e só o `service_role` escreve. Também não geram `events`.
  - `mercado_ativos` (ticker, tipo `acao`/`fii`/`tesouro`, nome, setor, segmento, ativo no universo);
  - `mercado_indicadores` (ticker, data, preço, liquidez média, P/L, P/VP, DY 12m, ROE, margem líquida, dívida líquida/EBITDA, anos de lucro, crescimento do lucro, cotistas, PL; taxa e vencimento no Tesouro);
  - `mercado_notas` (ticker, data, nota 0–10, critérios cumpridos em JSON, versão do método);
  - `mercado_macro` (data, Selic, CDI, IPCA 12m, IPCA esperado, Selic esperada).
- **Tabelas do usuário** (regras normais: `user_id`, RLS, `updated_at`, `deleted_at`, `events`):
  - `invest_profiles` (respostas do questionário, perfil `conservador`/`moderado`/`arrojado`, data);
  - `invest_analyses` (data, base em centavos, JSON da carteira e dos motivos, versão do método), só do dono, para mostrar o histórico.

## O método (regras próprias e públicas, mostradas na página)

### Quanto está disponível (só o dono)
`disponível = saldo em contas − contas a vencer nos próximos 30 dias − faturas abertas − o que falta para a reserva`.
- **Reserva:** 6 × a média das despesas dos últimos 3 meses (`serieMeses`). Enquanto ela não estiver completa, a primeira possibilidade é sempre completar a reserva em Tesouro Selic.
- Se o disponível der zero ou menos, a página diz isso e mostra só o que falta para a reserva.

### Divisão por classe (depois da reserva)

| Perfil | Tesouro Selic / pós | Tesouro IPCA+ | FIIs | Ações |
|---|---|---|---|---|
| Conservador | 50% | 35% | 10% | 5% |
| Moderado | 20% | 35% | 20% | 25% |
| Arrojado | 10% | 25% | 25% | 40% |

Prazo de cada classe:
- **curto** (até 1 ano): Tesouro Selic;
- **médio** (1 a 5 anos): IPCA+ com vencimento mais próximo, FIIs;
- **longo** (5 anos ou mais): IPCA+ longo, ações.

### Ações: 10 critérios, 1 ponto cada
1. Lucro em todos os últimos 5 anos.
2. Lucro crescendo em 5 anos (CAGR > 0).
3. ROE médio de 5 anos ≥ 10%.
4. Margem líquida ≥ 10% (bancos: ROE ≥ 15%, sem este critério).
5. Dívida líquida/EBITDA ≤ 2 (bancos e seguradoras: não se aplica, ponto dado).
6. Liquidez média diária ≥ R$ 5 milhões.
7. P/L entre 0 e 15.
8. P/VP ≤ 2.
9. DY 12m ≥ 4%.
10. Mais de 10 anos de bolsa (data de listagem).

### FIIs: 8 critérios
1. DY 12m ≥ Selic esperada − 2 p.p.
2. P/VP entre 0,85 e 1,05.
3. Liquidez média diária ≥ R$ 1 milhão.
4. Patrimônio ≥ R$ 500 milhões.
5. Cotistas ≥ 20 mil.
6. Pagou rendimentos em todos os últimos 12 meses.
7. Tijolo: ≥ 5 imóveis. Papel: sem calote informado (campo do informe).
8. Mais de 5 anos de existência.

### Tesouro
- **IPCA+:** taxa real ≥ 6% marca "taxa historicamente alta". A comparação é com a média da taxa nos últimos 5 anos, gravada em `mercado_indicadores`.
- **Prefixado:** aparece só quando a taxa supera a Selic esperada no vencimento em ≥ 1 p.p.
- Valor mínimo por título: lido da fonte do dia, nunca escrito no código.

### Escolha dos ativos (dono)
- Por classe, os 3 a 5 ativos de nota maior (≥ 7/10). Ações de setores diferentes: no máximo 2 do mesmo setor.
- Valores arredondados para cotas inteiras pelo preço do dia. A sobra volta para o Tesouro Selic.
- **Motivo de cada ativo:** fatos estruturados (critérios cumpridos, números, prazo) → o Groq escreve 2 a 3 frases **só com esses fatos**. Se o Groq falhar, usa um texto pronto montado com os mesmos fatos.
- Dados financeiros do dono são sensíveis: **só Groq, nunca Gemini**.
- A análise do dono roda **uma vez por dia**, na primeira abertura depois da atualização do mercado. Ela fica em `invest_analyses`. O botão "Atualizar" refaz a conta, mas os textos do Groq só são refeitos para ativos novos.

## A página "O que fazer?"

- Faixa fixa no topo: "Conteúdo informativo, não é recomendação de investimento. O JARVIS não tem registro na CVM e não executa ordens. Decida com cuidado." e um link para os termos.
- Primeiro acesso: o questionário de perfil (7 perguntas). Ele pode ser refeito por "Refazer perfil".
- **Dono:** base (saldo, descontos e disponível) → reserva → divisão por classe → cards por ativo (ticker, nome, nota, critérios ✓/✗, quanto, prazo e motivo) → "Dados de DD/MM às 21:00" → histórico dos últimos 30 dias.
- **Outros:** campo "Valor para simular (fictício)" → divisão por classe → listas "Cumprem os critérios" (placar e explicação dos indicadores, em ordem alfabética dentro de cada placar) → seção "Como o método funciona".
- Sem dados de hoje (a Action falhou): a página mostra os do último dia e avisa a data.

## Fora deste passo

- Ferramenta na conversa (`investimentos_ver`), aviso no resumo da manhã e o celular ficam para depois.
- Carteira real do usuário (o que ele já tem) e imposto de renda também ficam para depois.
