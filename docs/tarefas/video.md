# Ficha: vídeo no chat (Fase 4 · etapa 9)

Leia `CLAUDE.md` e `AGENTS.md` (Alfred) antes. Responda e comente em português do Brasil.

## Regras de sempre (não quebrar)
1. Toque só nos arquivos listados abaixo e nos testes. Não mexa em `apps/mobile`.
2. **Nunca grave nada no disco C:.**
3. **Não compile Rust, não rode o app, não mate processos.** O Rust compila só na nuvem (GitHub Actions).
4. Arquivos em **UTF-8**.
5. **Custo zero:** Groq grátis para o roteiro, Cloudflare Workers AI grátis para as imagens (o `gerarFlux` que já existe). Nada de serviço pago, nada de ffmpeg, nada de biblioteca nova de vídeo.
6. **O vídeo nunca é gravado no disco do PC**, nem em pasta temporária, a não ser quando o dono clicar com o botão direito em "Salvar vídeo". A montagem é feita em memória (canvas + `MediaRecorder`).
7. **Sem aba Criações, sem galeria.** O vídeo aparece só no chat, como a imagem.
8. Canal do Realtime, se usar algum: sempre `canalUnico` do core. Nome fixo quebra a tela.
9. Sem deploy, sem migração aplicada e sem release. No fim, deixe `docs/tarefas/revisar-video.md`.
10. **Os textos de prompt e de tela abaixo foram escritos pelo Claude: copie-os como estão.** Se precisar mudar uma palavra, anote em `revisar-video.md` o motivo.

## Como funciona (visão geral)
1. O dono pede: "faz um vídeo sobre…". O planejador chama `criacao_video`.
2. O servidor (`ia_conversar`) escreve o roteiro pelo Groq, gera 1 imagem por cena pelo FLUX, guarda as imagens no bucket privado `criacoes` e grava a linha em `creations` com `kind = 'video'` e `status = 'roteiro'`.
3. O PC, ao mostrar essa criação no chat, assume a montagem (`status` vira `montando`): baixa as imagens, gera a narração de cada cena com o Piper (`voz_falar`, que já existe), monta o vídeo em memória e envia o `.webm` ao bucket. A linha vira `pronta`.
4. O chat mostra o vídeo com controles. Botão direito em cima dele: só "Salvar vídeo". Em cima de imagem: só "Salvar imagem".

## 1. Migração `supabase/migrations/0035_criacoes_video.sql` (nova)
- `creations.kind`: aceitar `'imagem'` e `'video'`. Troque a constraint pelo mesmo padrão de `0033` (achar a constraint pelo `pg_get_constraintdef ... ilike '%kind%'`, apagar, criar de novo).
- `creations.status`: aceitar `'gerando'`, `'roteiro'`, `'montando'`, `'pronta'` e `'erro'`. Mesmo padrão.
- Nova coluna `creations.roteiro jsonb` (nula para imagem).
- Bucket `criacoes`: `allowed_mime_types` passa a `{image/jpeg, image/png, video/webm}` e `file_size_limit` passa a `62914560` (60 MB). Use `update storage.buckets ... where id = 'criacoes'`.
- Política nova `criacoes_dono_atualizar` em `storage.objects` para `update` com o mesmo `using`/`with check` das outras duas (dono pela 1ª pasta). Com `drop policy if exists` antes.
- Nada de `delete` de verdade, em nenhum lugar.

## 2. Servidor: `supabase/functions/ia_conversar/criacao.ts`
### 2.1 Ferramenta
Acrescente ao `registrar`:
```
criacao_video {pedido: "do que é o vídeo", cenas?: 3..5}
```
Regras novas, exatamente como estão:
```
- VÍDEO NOVO: "faz/cria/gera um vídeo sobre/de…" -> criacao_video. Não diga que não consegue fazer vídeos.
- Abrir ou tocar um vídeo que já existe (YouTube, arquivo do PC) não é criacao_video: é computador ou pesquisa.
```
- Detector: crie `DETECTOR_VIDEO = /\b(gera|gerar|crie|cria|criar|faz|fazer|monta|montar)\b.{0,40}\b(video|videos|clipe)\b/` e junte ao `DETECTOR` como os outros dois.

### 2.2 `criacaoVideo(ctx, args, deps)`
- `pedido` vazio → `erro('criacao_video', 'Do que deve ser o vídeo?')`.
- `cenas`: padrão 4, limite de 3 a 5.
- **Roteiro** pelo Groq (`conversar('groq', …)`, modelo padrão, `temperatura: 0.7`, `maxTokens: 1200`, JSON), com este system, exatamente como está:
```
Você escreve o roteiro de um vídeo curto narrado em português do Brasil.
Responda só com JSON: {"titulo":"até 6 palavras","cenas":[{"narracao":"1 ou 2 frases, até 30 palavras","imagem_en":"descrição visual da cena em inglês, para um gerador de imagens"}]}.
- Exatamente N cenas, em ordem, contando uma história com começo, meio e fim.
- A narração é falada por uma voz que só lê português: palavras em inglês vão escritas como se pronunciam.
- A imagem descreve o que se vê (lugar, pessoas, luz, estilo), sem texto escrito na imagem.
- Não invente fatos sobre pessoas reais.
```
  Troque `N` pelo número de cenas antes de enviar.
- Função pura `lerRoteiro(texto, n)`: aceita o JSON (inclusive dentro de cerca ```json), corta para `n` cenas, descarta cena sem `narracao` ou sem `imagem_en`, corta `narracao` em 240 caracteres. Devolve `null` se sobrar menos de 2 cenas. O pedido falha com `erro('criacao_video', 'Não consegui escrever o roteiro. Tente de novo.')`.
- Insira a linha em `creations`: `kind: 'video'`, `prompt: pedido`, `status: 'gerando'`, `width: 1024`, `height: 1024`.
- Para cada cena, `gerarFlux(imagem_en, 1024, 1024, …)` e upload em `${user_id}/${id}/cena-${i + 1}.jpg` (`image/jpeg`). Sem cota (`gerado.cota`) ou falha em qualquer cena: linha vira `status: 'erro'` com `error`, e a resposta é o erro (com a cota, a mesma mensagem da imagem).
- Tudo certo: `update` com `status: 'roteiro'`, `roteiro: { titulo, cenas: [{ narracao, imagem: caminho }] }`. Recibo `criacao_video` como o da imagem (o `desfazer.creations` que já existe serve).
- Resposta: `ok('criacao_video', '1 vídeo', 'Pronto, Senhor. Escrevi o roteiro de **${titulo}**; o vídeo está sendo montado aqui no PC.', { criacoes: [{ id }] }, [id])`.
- `criacao_listar` passa a mostrar `vídeo` ou `imagem` antes do status.

### 2.3 Testes (`regras.test.ts`)
1. `lerRoteiro`: JSON em cerca funciona; corta para `n`; cena incompleta sai; menos de 2 cenas → `null`.
2. `criacaoVideo` com `fetch`/Groq/`sb` falsos: 3 cenas → 3 uploads com o caminho `uid/id/cena-k.jpg` e `status: 'roteiro'` no fim; falha na 2ª imagem → `status: 'erro'` e nenhum `roteiro`.
3. Detector: "faz um vídeo sobre o mar" é criação; "abre o vídeo do YouTube" não é.

## 3. Core: `packages/core/src/jarvis.ts` (`jarvis.criacoes`)
- `porIds` devolve também `kind`, `roteiro` e `storage_path`.
- `assumirMontagem(id): Promise<boolean>`: `update creations set status='montando' where id = ? and status = 'roteiro'`, com `.select('id')`. Devolve `true` só se voltou 1 linha (é o que impede dois PCs de montarem o mesmo vídeo).
- `baixarArquivo(caminho): Promise<Blob | null>`: download do bucket `criacoes` por caminho (as cenas).
- `enviarVideo(id, blob): Promise<void>`: upload em `${uid}/${id}.webm` (`video/webm`, `upsert: true`) e `update` com `status: 'pronta'`, `storage_path`.
- `falharMontagem(id, motivo)`: `status: 'erro'`, `error: motivo`.
- `baixar(id)` já existe e serve para o vídeo pronto.

## 4. PC: montagem (`apps/desktop/src/montarVideo.ts`, novo)
`montarVideo(roteiro, baixarCena, falarBytes): Promise<Blob>`, sem tocar no disco:
- Canvas `720 × 720`, 30 quadros por segundo, `canvas.captureStream(30)`.
- Áudio: um `AudioContext`; cada narração vem de `invoke<ArrayBuffer>('voz_falar', { texto })` (o mesmo Piper do chat), decodificada com `decodeAudioData`. As cenas tocam em sequência num `MediaStreamAudioDestinationNode`. Se a voz natural não estiver instalada (`estadoVoz()`), a montagem falha com a mensagem `Instale a voz do J.A.R.V.I.S. (botão de voz) para montar vídeos.`
- Duração de cada cena = duração da narração + 0,6 s de pausa. Imagem com zoom lento de 1,00 para 1,08 durante a cena (efeito "Ken Burns") e 0,4 s de fade entre cenas.
- `MediaRecorder` com `video/webm;codecs=vp8,opus`, `videoBitsPerSecond: 2_500_000`. Junte os pedaços (`ondataavailable`) num `Blob` só.
- Limite: vídeo acima de 60 MB falha com `Vídeo grande demais.`
- Funções puras e testáveis no mesmo arquivo: `duracoesCenas(segundos[], pausa)` e `escalaNoTempo(t, duracao)` (1,00 → 1,08).

## 5. PC: chat (`apps/desktop/src/criacoesChat.ts`)
- O cache guarda também `kind` e `roteiro`.
- `aquecerCriacoes`: criação `video` com `status 'roteiro'` → `assumirMontagem(id)`; se `true`, monta (`montarVideo`), `enviarVideo` e troca o cache para o vídeo pronto. Erro → `falharMontagem(id, mensagem)` e mostra "Não gerou". Só uma montagem por vez no app (fila simples).
- Enquanto monta: o mesmo bloco "Gerando…", com o texto `Montando o vídeo…`.
- Pronto: `<video class="criacao-video" src="..." controls preload="metadata" title="Botão direito: Salvar vídeo"></video>` no lugar do `<img>`. Clique no vídeo não abre o ampliado: usa os controles do próprio `<video>`.
- `criacaoSob(el)` devolve `{ id, kind }` (ou `null`).
- `salvarCriacao(id)`: escolhe a extensão pelo `kind` (`.jpg` ou `.webm`) e passa `pasta: 'imagens'` ou `pasta: 'videos'` para o Rust.
- `avisarSalva(kind)`: `Imagem salva em D:\JARVIS\Criacoes\imagens\` ou `Vídeo salvo em D:\JARVIS\Criacoes\videos\`.
- CSS em `estilo.css`: `.criacao-video` com o mesmo tamanho e borda de `.criacao-img`.

## 6. PC: menu do botão direito (`apps/desktop/src/menuCopiar.ts`)
- Em cima de imagem: só `Salvar imagem`. Em cima de vídeo: só `Salvar vídeo`. Nunca os dois.
- Mensagem de erro: `Não salvei a imagem: …` ou `Não salvei o vídeo: …`.

## 7. Rust: `apps/desktop/src-tauri/src/controle.rs`
- `pc_salvar_criacao(nome, base64, pasta)`: `pasta` só aceita `"imagens"` ou `"videos"` (qualquer outro valor → `Err("Pasta inválida.")`).
- Limite de tamanho: 15 MB para `imagens`, 60 MB para `videos`.
- Extensão do `nome`: só `.jpg` em `imagens` e só `.webm` em `videos`.
- Continua passando por `caminho_dentro_criacoes`. Atualize a versão não-Windows com o parâmetro novo.
- Teste Rust (roda na nuvem): pasta inválida recusada; extensão errada recusada.

## 8. Testes (`pnpm.cmd test`)
- Os da seção 2.3.
- `duracoesCenas` e `escalaNoTempo` (começo 1,00, fim 1,08, meio ≈ 1,04).
- Menu: com um elemento de vídeo sob o mouse, os itens têm `Salvar vídeo` e não têm `Salvar imagem` (e o contrário para imagem), se a estrutura atual permitir testar sem DOM real; se não permitir, anote em `revisar-video.md`.

## Ao terminar
- `pnpm.cmd typecheck` e `pnpm.cmd test` passando.
- Commit curto em português, terminando com "Feito no Cursor".
- `docs/tarefas/revisar-video.md` com o que mudou, as decisões que você tomou e as dúvidas.
- Não publique: o Claude aplica a migração 0035, publica `ia_conversar`, solta a versão do PC e pede ao dono o teste.
