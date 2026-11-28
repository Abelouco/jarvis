-- Finanças v3: categorias do dono. O bank_id já existe desde a 0028 e vale para conta e cartão;
-- o app passa a gravá-lo também no cartão. Não apaga dado. As 7 categorias nascem na primeira abertura.
alter table public.fin_accounts add column if not exists bank_id text;

create table if not exists public.fin_categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 30),
  kind        text not null check (kind in ('despesa', 'receita')),
  color       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index if not exists fin_categories_nome_idx
  on public.fin_categories (user_id, lower(name), kind) where deleted_at is null;

alter table public.fin_categories enable row level security;
drop policy if exists fin_categories_dono on public.fin_categories;
create policy fin_categories_dono on public.fin_categories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop trigger if exists fin_categories_updated_at on public.fin_categories;
create trigger fin_categories_updated_at before update on public.fin_categories
  for each row execute function public.set_updated_at();
drop trigger if exists fin_categories_event on public.fin_categories;
create trigger fin_categories_event after insert or update or delete on public.fin_categories
  for each row execute function public.log_entity_event();
do $$
begin
  alter publication supabase_realtime add table public.fin_categories;
exception when duplicate_object then null;
end $$;
