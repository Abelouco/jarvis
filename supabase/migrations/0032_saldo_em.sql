-- Finanças v5: o saldo digitado (e a fatura em aberto do cartão) vale em uma data.
-- Lançamento com occurred_on até esse dia já está dentro do valor e não entra de novo na soma.
alter table public.fin_accounts add column if not exists balance_on date;

update public.fin_accounts
set balance_on = (created_at at time zone 'America/Sao_Paulo')::date
where balance_on is null;
