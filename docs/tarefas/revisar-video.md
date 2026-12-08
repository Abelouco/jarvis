# Revisar: vídeo no chat

Cursor implementou a ficha `docs/tarefas/video.md`. Sem deploy, sem migração aplicada e sem release.

## O que mudou
- Migração `supabase/migrations/0035_criacoes_video.sql`: `kind` aceita `imagem` e `video`; `status` aceita `gerando`, `roteiro`, `montando`, `pronta` e `erro`; coluna `roteiro jsonb`; bucket `criacoes` aceita `video/webm` até 60 MB (62.914.560 bytes); política `criacoes_dono_atualizar`.
- `supabase/functions/ia_conversar/criacao.ts`: ferramenta `criacao_video`, `lerRoteiro`, detector de vídeo e `criacao_listar` mostrando `vídeo` ou `imagem` antes do status.
- `packages/core/src/jarvis.ts`: `porIds` devolve `kind`, `roteiro` e `storage_path`; `assumirMontagem`, `baixarArquivo`, `enviarVideo`, `falharMontagem`.
- `apps/desktop/src/montarVideo.ts`: montagem em memória (canvas 720×720, Piper, MediaRecorder webm). Nada é gravado no disco nessa etapa.
- `apps/desktop/src/criacoesChat.ts`: fila de uma montagem por vez, cartão `Montando o vídeo…`, `<video controls>` e salvar em `videos` ou `imagens`.
- `apps/desktop/src/menuCopiar.ts`: em imagem, só "Salvar imagem"; em vídeo, só "Salvar vídeo".
- `apps/desktop/src/estilo.css`: `.criacao-video` no mesmo tamanho do cartão da imagem.
- `apps/desktop/src-tauri/src/controle.rs`: `pc_salvar_criacao(nome, base64, pasta)` só aceita `imagens` (`.jpg`, 15.000.000 bytes) ou `videos` (`.webm`, 62.914.560 bytes). A versão não-Windows ganhou o parâmetro `pasta`.

## Testes
- `pnpm.cmd test`: 143 passaram, 0 falharam.
- `pnpm.cmd typecheck`: passou.
- Rust não foi compilado aqui (a ficha manda deixar o `cargo test` para a nuvem). Os testes novos são `recusa_pasta_invalida` e `recusa_extensao_errada`.

## Decisões
- `cenas` omitido vira 4; valor fora de 3..5 é preso nesse intervalo.
- O prompt do roteiro foi copiado como está. Só a letra `N` de "Exatamente N cenas" vira o número antes de enviar. A chamada usa Groq, modelo padrão, `temperatura: 0.7`, `maxTokens: 1200` e JSON.
- O recibo de `criacao_video` segue o da imagem: grava no sucesso e quando a geração da imagem falha; não apaga arquivo do bucket.
- `assumirMontagem` só muda a linha se `status` ainda é `roteiro`. Zero linhas: este PC não monta.
- A assinatura do chat em `main.ts` não inclui o status da criação (arquivo fora da ficha). Quando a montagem termina, o cartão é trocado na hora, sem esperar um redesenho do chat.
- O menu de verdade depende do DOM e do Tauri. A escolha do rótulo único está em `textoMenuCriacao` (`montarVideo.ts`), usada pelo menu, e o teste cobre isso: vídeo tem "Salvar vídeo" e não tem "Salvar imagem"; imagem, o contrário.
- O cursor de lupa fica só na imagem. O vídeo usa os controles nativos e o clique não abre o ampliado.
- Se o relógio de áudio não andar, a montagem desiste cerca de 5 s depois do fim previsto, para a fila não travar.
- Imagem grande demais continua em 15.000.000 bytes (o teto que já existia). Vídeo usa 62.914.560, o mesmo número da migração.

## Para o Claude publicar
1. Aplicar a migração 0035.
2. Publicar a Edge Function `ia_conversar`.
3. Soltar a versão do PC e pedir o teste ao dono: pedir um vídeo, ver "Montando o vídeo…", o player no chat, botão direito "Salvar vídeo" em `D:\JARVIS\Criacoes\videos\`, e "Salvar imagem" só na imagem. A voz natural precisa estar instalada.

## Dúvida
`apps/desktop/src/computador.ts` (fora da ficha) ainda chama `pc_salvar_criacao` sem `pasta`. O servidor não grava mais o comando `salvar_criacao`; o caminho do chat passa `imagens` ou `videos`. Se esse comando antigo voltar a ser usado, o Tauri recusa por falta do argumento. O conserto é uma linha: `pasta: 'imagens'`.
