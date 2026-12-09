-- "O que fazer?": dados públicos de mercado e a análise do usuário.
-- Exceção aprovada no desenho: mercado_* não tem dono, não tem user_id e não gera events.
-- Qualquer usuário logado lê. Só o service_role escreve (não há policy de escrita).
-- invest_profiles e invest_analyses seguem as regras do banco.

create table if not exists public.mercado_ativos (
  ticker  text primary key,
  tipo    text not null check (tipo in ('acao', 'fii', 'tesouro')),
  nome    text not null,
  setor   text,
  segmento text,
  ativo   boolean not null default true
);

create table if not exists public.mercado_indicadores (
  ticker              text not null references public.mercado_ativos (ticker),
  data                date not null,
  preco_cents         bigint,
  liquidez_cents      bigint,
  pl                  numeric,
  pvp                 numeric,
  dy                  numeric,
  roe                 numeric,
  margem              numeric,
  divida_ebitda       numeric,
  anos_lucro          smallint,
  crescimento_lucro   numeric,
  cotistas            integer,
  pl_cents            bigint,
  anos_bolsa          numeric,
  anos_existencia     numeric,
  rendimentos_12m     boolean,
  imoveis             integer,
  calote              boolean,
  tipo_fii            text,
  taxa                numeric,
  taxa_media_5a       numeric,
  vencimento          date,
  valor_minimo_cents  bigint,
  primary key (ticker, data)
);

create table if not exists public.mercado_notas (
  ticker    text not null references public.mercado_ativos (ticker),
  data      date not null,
  nota      smallint not null check (nota between 0 and 10),
  criterios jsonb not null,
  metodo    text not null,
  primary key (ticker, data)
);
create index if not exists mercado_notas_data_idx on public.mercado_notas (data desc);

create table if not exists public.mercado_macro (
  data            date primary key,
  selic           numeric,
  cdi             numeric,
  ipca_12m        numeric,
  ipca_esperado   numeric,
  selic_esperada  numeric
);

alter table public.mercado_ativos enable row level security;
alter table public.mercado_indicadores enable row level security;
alter table public.mercado_notas enable row level security;
alter table public.mercado_macro enable row level security;

drop policy if exists mercado_ativos_leitura on public.mercado_ativos;
create policy mercado_ativos_leitura on public.mercado_ativos for select to authenticated using (true);
drop policy if exists mercado_indicadores_leitura on public.mercado_indicadores;
create policy mercado_indicadores_leitura on public.mercado_indicadores for select to authenticated using (true);
drop policy if exists mercado_notas_leitura on public.mercado_notas;
create policy mercado_notas_leitura on public.mercado_notas for select to authenticated using (true);
drop policy if exists mercado_macro_leitura on public.mercado_macro;
create policy mercado_macro_leitura on public.mercado_macro for select to authenticated using (true);

create table if not exists public.invest_profiles (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  respostas    jsonb not null,
  perfil       text not null check (perfil in ('conservador', 'moderado', 'arrojado')),
  data         date not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create unique index if not exists invest_profiles_um_idx on public.invest_profiles (user_id) where deleted_at is null;

create table if not exists public.invest_analyses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  dia         date not null,
  base_cents  bigint not null,
  carteira    jsonb not null,
  metodo      text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index if not exists invest_analyses_dia_idx on public.invest_analyses (user_id, dia) where deleted_at is null;

do $$
declare t text;
begin
  foreach t in array array['invest_profiles', 'invest_analyses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_dono', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_dono', t);
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('drop trigger if exists %I on public.%I', t || '_event', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_entity_event()', t || '_event', t);
  end loop;
end $$;
