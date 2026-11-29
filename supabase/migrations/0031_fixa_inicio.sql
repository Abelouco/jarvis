-- Finanças v4: primeiro vencimento da conta fixa e teto mensal da categoria.
-- Não apaga dado. starts_on nasce com a data de criação; a parcela com fim é corrigida abaixo.

alter table public.fin_recurring
  add column if not exists starts_on date;

alter table public.fin_categories
  add column if not exists monthly_budget_cents bigint;

alter table public.fin_categories
  drop constraint if exists fin_categories_orcamento_check;

alter table public.fin_categories
  add constraint fin_categories_orcamento_check
  check (monthly_budget_cents is null or monthly_budget_cents > 0);

-- Parcelada já existente, ainda sem início: se o dia de vencimento no mês da criação
-- já passou (ou é o próprio dia), o primeiro vencimento vai para o mês seguinte.
update public.fin_recurring as f
set starts_on = s.dia
from (
  select
    id,
    make_date(
      ano,
      mes,
      least(
        day_of_month,
        extract(day from (make_date(ano, mes, 1) + interval '1 month' - interval '1 day'))::int
      )
    ) as dia
  from (
    select
      id,
      day_of_month,
      extract(year from alvo)::int as ano,
      extract(month from alvo)::int as mes
    from (
      select
        id,
        day_of_month,
        case
          when day_of_month <= extract(day from (created_at at time zone 'America/Sao_Paulo'))::int
            then date_trunc('month', created_at at time zone 'America/Sao_Paulo')::date + interval '1 month'
          else date_trunc('month', created_at at time zone 'America/Sao_Paulo')::date
        end as alvo
      from public.fin_recurring
      where total_installments is not null
        and starts_on is null
    ) escolhido
  ) partes
) as s
where f.id = s.id;

update public.fin_recurring
set starts_on = (created_at at time zone 'America/Sao_Paulo')::date
where starts_on is null;

alter table public.fin_recurring
  alter column starts_on set default ((now() at time zone 'America/Sao_Paulo')::date);

alter table public.fin_recurring
  alter column starts_on set not null;
