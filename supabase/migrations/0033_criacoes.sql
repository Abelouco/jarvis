-- Fase 4 · Etapa 9 (só imagem): criações geradas (FLUX no Cloudflare Workers AI).
-- O arquivo fica no PC em D:\JARVIS\Criacoes\; o banco guarda o caminho local.
-- Novos kinds de pc_commands: salvar_criacao, apagar_criacao.

create table if not exists public.creations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('imagem')),
  prompt      text not null,
  prompt_en   text not null default '',
  status      text not null default 'gerando' check (status in ('gerando', 'pronta', 'erro')),
  local_path  text,
  width       int,
  height      int,
  error       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists creations_user_created_idx
  on public.creations (user_id, created_at desc) where deleted_at is null;

alter table public.creations enable row level security;
drop policy if exists creations_dono on public.creations;
create policy creations_dono on public.creations for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop trigger if exists creations_updated_at on public.creations;
create trigger creations_updated_at before update on public.creations
  for each row execute function public.set_updated_at();
drop trigger if exists creations_event on public.creations;
create trigger creations_event after insert or update or delete on public.creations
  for each row execute function public.log_entity_event();
do $$ begin
  alter publication supabase_realtime add table public.creations;
exception when duplicate_object then null;
end $$;

-- pc_commands: salvar e apagar arquivo da criação no PC
do $$
declare nome text;
begin
  for nome in
    select conname from pg_constraint
     where conrelid = 'public.pc_commands'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.pc_commands drop constraint %I', nome);
  end loop;
  alter table public.pc_commands add constraint pc_commands_kind_check
    check (kind in (
      'abrir', 'midia', 'achar_arquivo', 'ver_tela', 'controlar', 'comando', 'digitar',
      'salvar_criacao', 'apagar_criacao'
    ));
end $$;
