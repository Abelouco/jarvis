# Ficha: topo limpo, sem aba Lembretes, imagens certas e criação de imagem (v0.2.15)

Leia `CLAUDE.md` antes. Responda e comente em português do Brasil. Não mexa em `apps/mobile`.
**Nunca grave nada no disco C:** (cache, temp, download, saída). Tudo em D:.

## 1. Tirar os botões "Sincronizado" e "Google" do topo
Arquivo `apps/desktop/src/main.ts`.
1. Apague `<span class="estado" id="estado">…</span>` (linha ~208) e `<button class="conta google" id="google" …>` (linha ~209).
2. A função que escreve `NOME_ESTADO` (linha ~582) passa a não fazer nada na tela. O sync continua igual por dentro. Se o estado for `erro` ou `offline` por mais de 60 s, mostre a frase em `#erro-chat` uma vez só.
3. Tire a chamada `ligarBotaoGoogle(...)` (linha ~270). **Não apague** `conexoes.ts`, que fica para o passo 5.
4. A conexão do Google passa a ser pela conversa: "conecta meu Google", "desconecta o Google", "meu Google está conectado?".
   - Crie no servidor, em `supabase/functions/ia_conversar/email.ts`, as ferramentas `google_conectar`, `google_desconectar` e `google_status`, registradas no planejador como as outras.
   - `google_conectar` devolve na resposta um campo `acao: { tipo: 'abrir_url', url }` com a URL do `google_conectar?acao=iniciar` que `conexoes.ts` já monta hoje. O app abre essa URL no navegador (reuse a função de `conexoes.ts` exportada).
   - `google_desconectar` pede `cf_`.
5. Apague as regras CSS órfãs de `.estado` e `.conta.google` em `estilo.css`.

## 2. Tirar a aba Lembretes, mantendo a função
1. Em `main.ts`:
   - tire `'lembretes'` do tipo `Aba` (linha ~148) e da lista da aba salva (linha ~152), que passa a cair em `conversa`;
   - tire o botão `data-aba="lembretes"` (linha ~228), a `<div id="vista-lembretes">` (linha ~250) e a linha do `hidden` (linha ~444).
2. Em `lembretes.ts`, separe o vigia da tela:
   - crie `export function ligarVigiaLembretes(op)` com o `vigiar` a cada 15 s, o alarme (`bipe`) e o `notificarWindows`;
   - `main.ts` chama só essa função;
   - apague `htmlLembretes`, `desenharLista` e o formulário. Mantenha os tipos e o CSS que o vigia usa; apague o resto do CSS da aba.
3. As ferramentas `lembretes_*` da conversa não mudam. A aba Hoje continua mostrando os lembretes do dia.
4. Teste à mão: diga "me lembra daqui 2 minutos de beber água" e confira o toast do Windows.

## 3. Imagens só quando forem coerentes com o pedido
Arquivos: `supabase/functions/ia_conversar/busca.ts`, `index.ts` e um novo `imagens.ts`.

Hoje o app mostra tudo o que o Tavily devolve. O dono pediu um mapa e recebeu imagens que não eram mapas.

1. Crie `imagens.ts` com `filtrarImagens(pedido: string, imagens: Imagem[]): Promise<Imagem[]>`:
   - **Passo A (barato):** uma chamada ao Groq `openai/gpt-oss-120b` com o pedido e a lista `{i, url, descricao}`. Pede JSON `{"manter":[i…]}` só das imagens cuja descrição mostra o que foi pedido. O tipo conta: se pediu mapa, só mapa. Se pediu um personagem, só esse personagem.
   - **Passo B (conferência):** as que passaram vão ao modelo de visão (`chamarGroqVisao` de `modelos_groq.ts`), até 6, em paralelo, com timeout de 6 s cada. A pergunta é "Esta imagem é <pedido>? Responda só SIM ou NAO". Fica só o SIM. Se a visão falhar ou estourar o tempo, a imagem do passo A fica.
   - Devolve no máximo 6, na ordem original. Pode devolver 0, 1, 2…: **nunca complete com imagem fraca**.
2. Em `index.ts`, quando `querImagens`:
   - rode `filtrarImagens`;
   - se sobrar 0, faça **uma segunda rodada** do `buscar` só de imagens, com 2 consultas novas em inglês geradas pelo Groq (ex.: "Elden Ring Limgrave map", "Limgrave interactive map");
   - filtre de novo e junte, sem repetir URL.
3. Se mesmo assim sobrar 0, a resposta diz claramente "Não achei um mapa (ou imagem) específico de X." e **logo em seguida dá a localização ou descrição em texto**, tirada dos trechos citados. Nunca responda só que não achou.
4. Prompt (linha ~72 de `index.ts`): troque a regra das imagens por estas duas:
   - "O JARVIS mostra imagens e mapas na tela e também gera imagens novas. Nunca diga que não consegue gerar, enviar ou mostrar imagens ou mapas."
   - "Se nenhuma imagem coerente veio, diga que não achou e responda em texto com o que os trechos dizem."
5. Inclua no autoconhecimento (onde estão as outras capacidades) a linha "mostro imagens da web e gero imagens novas (salvas no PC)".
6. Velocidade:
   - o passo A roda em paralelo com a escrita da resposta (`Promise.all`); o passo B só nas que passaram;
   - registre `tempos.imagens` no log, como os outros tempos;
   - meta: o filtro custa no máximo 3 s a mais quando há imagens, e nada quando não há.
7. Testes em `regras.test.ts` (com fetch falso):
   - pedido de mapa com 4 imagens, 2 delas mapa → sobram 2;
   - todas rejeitadas → chama a segunda rodada;
   - visão falha → fica o resultado do passo A.

## 4. Gerar imagens (etapa 9, só imagem)
**Serviço:** Cloudflare Workers AI, modelo `@cf/black-forest-labs/flux-1-schnell`, de graça até a cota do dia. Os segredos `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_AI_TOKEN` o Claude coloca no Supabase. Se faltarem, a ferramenta responde "a geração de imagens ainda não está configurada".

1. **Migração** `supabase/migrations/0033_criacoes.sql`, tabela `creations`, seguindo as regras do banco do `CLAUDE.md`:
   - colunas `id uuid`, `user_id`, `kind text check (kind in ('imagem'))`, `prompt text`, `prompt_en text`, `status text check (status in ('gerando','pronta','erro'))`, `local_path text`, `width int`, `height int`, `error text`, `created_at`, `updated_at`, `deleted_at`;
   - RLS por dono, trigger de `updated_at`, `log_entity_event`, e Realtime ligado.
   - Não aplique: o Claude aplica.
2. **Servidor:** novo `supabase/functions/ia_conversar/criacao.ts` com `criacao_imagem` e `criacao_listar`:
   - `criacao_imagem({ pedido, largura?, altura?, quantidade? })`:
     - o Groq reescreve o pedido em prompt em inglês detalhado (`prompt_en`); sem filtro de direitos autorais, é uso pessoal do dono;
     - padrão 1024×1024, `steps: 4`, quantidade 1 a 4;
     - chama `https://api.cloudflare.com/client/v4/accounts/{id}/ai/run/@cf/black-forest-labs/flux-1-schnell`, que devolve `result.image` em base64 JPEG;
     - grava a linha em `creations` (status `pronta`) e manda a imagem ao PC por `pc_commands` com `tipo: 'salvar_criacao'` e `{ id, base64, nome }`;
     - o base64 **não** vai para `messages`;
     - a resposta do chat traz `criacoes: [{ id }]` para o app desenhar;
     - erro 429 ou cota: "acabou a cota de imagens de hoje; amanhã volta" e status `erro`.
   - `criacao_listar({ quantos? })`: as últimas criações, com prompt e data.
   - Não pede `cf_`, porque não é arriscado, mas gera recibo em `undo_receipts`. Desfazer = `deleted_at` + apagar o arquivo pelo comando `apagar_criacao`.
   - Registre as duas no planejador. Exemplos de frase: "gera uma imagem de…", "cria um desenho de…", "faz um wallpaper…".
3. **PC (Rust):** em `apps/desktop/src-tauri/src/controle.rs`, trate `salvar_criacao` e `apagar_criacao`:
   - a pasta é `D:\JARVIS\Criacoes\imagens\AAAA-MM\`. Se o D: não existir, **não grave em C:**: devolva erro "disco D: não encontrado";
   - nome do arquivo: `AAAA-MM-DD_HHMM_<5 palavras do pedido sem acento>_<id curto>.jpg`;
   - grave, atualize `creations.local_path` e responda o comando;
   - `apagar_criacao` move o arquivo para a Lixeira do Windows (não apaga de vez);
   - crie a pasta `Criacoes` fora do git: adicione `Criacoes/` ao `.gitignore`.
4. **Tela do chat:**
   - quando a resposta tiver `criacoes`, mostre as imagens, lendo o arquivo local pelo `convertFileSrc` do Tauri (libere `D:\JARVIS\Criacoes\**` no `assetProtocol.scope` do `tauri.conf.json`);
   - enquanto status é `gerando`, um quadro com pulso;
   - clicar na imagem abre o arquivo; um botão pequeno "abrir pasta" abre a pasta no Explorer.
5. **Núcleo:** cada criação vira nó (cor rosa) e aparece em Memória, como os outros tipos.
6. **Testes:**
   - montagem do nome do arquivo (acento, espaço, 5 palavras);
   - `criacao_imagem` com fetch falso: base64 ok → linha `pronta` + comando; 429 → `erro` com a frase da cota;
   - o Rust recusa caminho fora de `D:\JARVIS\Criacoes`.

## Regras de segurança
1. Nenhum token, base64 ou chave entra em log, `messages` ou commit.
2. O comando `salvar_criacao` só grava dentro de `D:\JARVIS\Criacoes\` (confira o caminho canônico no Rust, sem `..`).
3. Nada vai para o C:.
4. Valores pessoais reais nunca entram em testes ou na ficha.

## Ao terminar
- `pnpm.cmd test` e o typecheck (`apps/desktop` e `packages/core`) passando.
- Commit com mensagem curta em português.
- Não publique funções, não aplique a migração e não gere versão: o Claude faz isso na revisão.
