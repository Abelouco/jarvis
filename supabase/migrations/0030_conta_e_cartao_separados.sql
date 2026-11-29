-- Conta e cartão do mesmo banco podem ter o mesmo nome (ex.: conta "Pagbank" e cartão "Pagbank").
-- Antes o índice único era só (dono, nome) e misturava os dois tipos.
drop index if exists public.fin_accounts_nome_idx;
create unique index if not exists fin_accounts_nome_idx
  on public.fin_accounts (user_id, kind, lower(name)) where deleted_at is null;
