# Revisar: pesquisa v3 (v0.2.23) — feito no Cursor

Ficha: `docs/tarefas/pesquisa-v3.md`. **Nada foi publicado** (sem deploy, sem release, sem migração).

## O que mudou
- `supabase/functions/ia_conversar/pesquisa/` (novo), um módulo por fase:
  - `orcamento.ts`: constantes (`TETO_CREDITOS_TAVILY = 12`, `TETO_MS = 90_000`, 70 s para cortar extras, 3 rodadas, 6 chamadas por fonte grátis) e a classe `Orcamento` (créditos, chamadas, tempo por fase).
  - `entender.ts` (fase 1): `entender` com Groq `openai/gpt-oss-120b` em JSON; fallback `entendimentoMinimo`. Também decide `reusar` (pesquisa anterior) e `pesquisar: false` (pergunta sobre o próprio app), como o antigo `planejar`.
  - `coletar.ts` (fase 2): Tavily `advanced` + `include_raw_content: 'markdown'` + `max_results: 6` (`topic: 'news'` quando `recente`); Fandom (`list=search` + `action=parse` das 2 melhores); Wikipedia pt/en; Jina Reader só para as 2 primeiras páginas sem texto inteiro; `wikitextParaTexto`. `Promise.allSettled`, timeouts 20/12/15 s, `User-Agent: JARVIS-pesquisa/1.0`.
  - `ranquear.ts` (fase 3): `partirEmPassagens` (800 + 150), `pontuar` (BM25 + bônus/corte), `ranquear`, `escolherPassagens` (24.000 caracteres, 4 por URL, sem repetir).
  - `suficiencia.ts` (fase 4): `conferirSuficiencia`; rodada extra só com as novas consultas.
  - `pipeline.ts`: `pesquisar` (fases 1 a 4, até 3 rodadas, reaproveitamento).
  - `escrever.ts` (fase 5) e `verificar.ts` (fase 6); `redigir.ts` junta as duas (reescreve uma vez se mais de 30% das frases saírem) e converte `[n]` em fontes (`citarFontes`, uma fonte por página).
  - `nome.ts` e `tipos.ts`: código movido de `busca.ts` (sem mudar comportamento).
- `busca.ts` virou a fachada: `buscar`, `blocoTrechos`, `fontesDe`, `buscarSoImagens`, `lerResultados` com a mesma assinatura. `buscar` ganhou `opcoes.sensivel` e checa a conversa por conta própria (nada de `fetch` quando sensível). **Removidos:** `planejar`, `planejarSegundaRodada`, `tavilyExtract` e o antigo teto de 8 créditos.
- `index.ts`: a escrita passa por `redigir` (o laço Groq → Gemini virou o `escritor`); memória de pesquisas só grava se `podeGuardar` (verificada + todas as subperguntas respondidas + citou fonte) e `question` recebe `entendimento.pergunta_completa`. Import de `blocoTrechos`/`fontesDe` saiu. `fontesCitadas` ficou no arquivo sem uso (não consegui apagar com segurança; pode remover).
- Testes em `regras.test.ts`: saíram os de `planejar` e do teto de 8 créditos; entraram os 9 da ficha mais `citarFontes`, `lerSuficiencia` e `Orcamento`. `pnpm.cmd typecheck` e `pnpm.cmd test` passam (130 testes).

## Falta publicar (Claude)
1. `npx.cmd -y supabase@latest functions deploy ia_conversar --project-ref pmqxeikcnuywvcxkeoep --use-api --yes`.
2. Testar no ar com as perguntas do Dyter, da carne seca (Medieval Dynasty) e do Extração. Olhar o log `pesquisa { rodadas, creditos, fontes, passagens, ms_por_fase, verificadas, removidas }`.

## Dúvidas e riscos
- **Cota do Groq grátis:** `gpt-oss-120b` tem limite de tokens por minuto baixo. Uma pergunta manda ~6 mil tokens de passagens para a conferência (fase 4, até 3 vezes), mais ~7 mil na escrita (e de novo na reescrita). Se aparecer `limite do groq`, a conferência cai em "desconhecida" (segue sem bloquear, mas não grava na memória) e a escrita cai no Gemini. Se isso acontecer muito, reduzir `MAX_CHARS_PASSAGENS` ou mandar passagens cortadas só para a fase 4.
- **Verificador:** usei `openai/gpt-oss-20b` como "modelo rápido" (`MODELO_VERIFICADOR` em `orcamento.ts`). Se o Groq o aposentar, `conversar` tenta o modelo preferido da conta.
- **Prompt de sistema:** `promptSistema` (no `index.ts`, bloco PESQUISA) ainda manda "confirmar em 2 fontes" e termina com "Recomendação/Próximos passos". O bloco novo da escrita diz que as regras dele valem mais (uma fonte basta, sem Recomendação genérica), mas o ideal é o Claude enxugar o bloco antigo.
- **Wikitext:** modelos `{{...}}` somem por inteiro, como a ficha pede, então dados que só existem em infobox/receita (modelos) não chegam. Se a wiki da carne seca guardar a receita num modelo, vale pensar em manter os argumentos de alguns modelos.
- **Fandom:** só wikis em `<x>.fandom.com` (inglês). Wikis em outro idioma (`/pt-br/`) não entram.
- **Imagens:** com pedido de imagem, só a 1ª consulta da 1ª rodada pede `include_images`; se nada vier, o `buscarSoImagens` de antes continua valendo.
- Nada de `deno check` aqui (só `tsc` com um shim de `Deno` nos arquivos de `busca.ts` e `pesquisa/`, sem erros). O `index.ts` não foi checado por tipo; o Claude vê no deploy.
