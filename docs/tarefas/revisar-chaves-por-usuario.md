# Revisar: chaves por usuário

O Cursor implementou a ficha. Nada foi publicado.

## Publicar (Claude)

- Migração `supabase/migrations/0037_chaves_usuario.sql` (não aplicada).
- Edge Functions, sem release: `chaves` (verify_jwt ligado, o padrão), `ia_conversar`, `ia_tela`, `ia_controlar`, `ia_transcrever`.

## Decisões

- O trigger `log_entity_event` só grava `user_id`, `kind`, `entity_type` e `entity_id`. Não copia `impressao` nem `vault_secret_id`, então foi ligado.
- O botão Google saiu do topo (a conversa abre o OAuth). O botão **Chaves** ficou ao lado de Sair, visível para todos.
- `MSG_SEM_CHAVE` saiu de `dono.ts`: as quatro funções passaram a responder `faltam_chaves`.
- Se `chaves` ainda não estiver no ar, o PC não trava o chat no login. O 403 do servidor abre o assistente.
