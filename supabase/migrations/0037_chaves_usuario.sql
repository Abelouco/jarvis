-- Chaves de IA por usuário (Groq, Gemini, Tavily). A chave em si fica só no Vault.
-- O app só lê status (RLS de select). Gravar, ler e apagar é a Edge Function `chaves`, com service_role.
-- log_entity_event grava só user_id, kind, entity_type e entity_id: impressao e vault_secret_id não vão para events.

create table if not exists public.user_api_keys (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  servico         text not null check (servico in ('groq', 'gemini', 'tavily')),
  impressao       text not null,
  final           text not null,
  vault_secret_id uuid,
  status          text not null default 'ok' check (status in ('ok', 'invalida')),
  verificada_em   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);

create unique index if not exists user_api_keys_usuario_servico_idx
  on public.user_api_keys (user_id, servico) where deleted_at is null;
create unique index if not exists user_api_keys_impressao_idx
  on public.user_api_keys (impressao) where deleted_at is null;

alter table public.user_api_keys enable row level security;
drop policy if exists user_api_keys_dono_ler on public.user_api_keys;
create policy user_api_keys_dono_ler on public.user_api_keys
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke insert, update, delete on table public.user_api_keys from anon, authenticated;

drop trigger if exists user_api_keys_updated_at on public.user_api_keys;
create trigger user_api_keys_updated_at before update on public.user_api_keys
  for each row execute function public.set_updated_at();
drop trigger if exists user_api_keys_event on public.user_api_keys;
create trigger user_api_keys_event after insert or update or delete on public.user_api_keys
  for each row execute function public.log_entity_event();

-- ---------- chave no Vault (só service_role) ----------
create or replace function public.chave_guardar(
  p_user uuid, p_servico text, p_chave text, p_impressao text, p_final text
)
returns uuid
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  antigo_id    uuid;
  antigo_vault uuid;
  novo_vault   uuid;
  novo_id      uuid;
begin
  if p_servico not in ('groq', 'gemini', 'tavily') then
    raise exception 'servico_invalido';
  end if;
  if exists (
    select 1 from public.user_api_keys
     where impressao = p_impressao and deleted_at is null and user_id <> p_user
  ) then
    raise exception 'chave_em_uso';
  end if;

  select id, vault_secret_id into antigo_id, antigo_vault
    from public.user_api_keys
   where user_id = p_user and servico = p_servico and deleted_at is null
   limit 1;
  if antigo_id is not null then
    update public.user_api_keys set deleted_at = now() where id = antigo_id;
    if antigo_vault is not null then
      delete from vault.secrets where id = antigo_vault;
    end if;
  end if;

  if exists (
    select 1 from public.user_api_keys
     where impressao = p_impressao and deleted_at is null
  ) then
    raise exception 'chave_em_uso';
  end if;

  novo_vault := vault.create_secret(
    p_chave,
    'chave_' || p_user::text || '_' || p_servico || '_' || gen_random_uuid()::text,
    'chave de IA do usuário'
  );
  insert into public.user_api_keys (user_id, servico, impressao, final, vault_secret_id, status, verificada_em)
  values (p_user, p_servico, p_impressao, p_final, novo_vault, 'ok', now())
  returning id into novo_id;
  return novo_id;
end;
$$;

create or replace function public.chave_ler(p_user uuid, p_servico text)
returns text
language sql
security definer
set search_path = public, vault
as $$
  select s.decrypted_secret
    from public.user_api_keys k
    join vault.decrypted_secrets s on s.id = k.vault_secret_id
   where k.user_id = p_user
     and k.servico = p_servico
     and k.status = 'ok'
     and k.deleted_at is null
   limit 1;
$$;

create or replace function public.chave_marcar_invalida(p_user uuid, p_servico text)
returns void
language sql
security definer
set search_path = public, vault
as $$
  update public.user_api_keys
     set status = 'invalida'
   where user_id = p_user and servico = p_servico and deleted_at is null;
$$;

create or replace function public.chave_apagar(p_user uuid, p_servico text)
returns void
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  atual_id    uuid;
  atual_vault uuid;
begin
  select id, vault_secret_id into atual_id, atual_vault
    from public.user_api_keys
   where user_id = p_user and servico = p_servico and deleted_at is null
   limit 1;
  if atual_id is null then
    return;
  end if;
  update public.user_api_keys set deleted_at = now() where id = atual_id;
  if atual_vault is not null then
    delete from vault.secrets where id = atual_vault;
  end if;
end;
$$;

revoke all on function public.chave_guardar(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.chave_ler(uuid, text) from public, anon, authenticated;
revoke all on function public.chave_marcar_invalida(uuid, text) from public, anon, authenticated;
revoke all on function public.chave_apagar(uuid, text) from public, anon, authenticated;
grant execute on function public.chave_guardar(uuid, text, text, text, text) to service_role;
grant execute on function public.chave_ler(uuid, text) to service_role;
grant execute on function public.chave_marcar_invalida(uuid, text) to service_role;
grant execute on function public.chave_apagar(uuid, text) to service_role;
