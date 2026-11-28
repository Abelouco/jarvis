-- Finanças v2: bandeira, banco, moeda, conta fixa com fim.
-- Lições: prioridade (deslike repetido) e escopos tela, imagens, finanças e computador.
-- Não aplica câmbio. O logo do banco não fica no banco de dados.
-- Os checks são constraints nomeadas, para a próxima migração poder trocá-los.

alter table public.fin_accounts add column if not exists brand text;
alter table public.fin_accounts drop constraint if exists fin_accounts_brand_check;
alter table public.fin_accounts add constraint fin_accounts_brand_check
  check (brand is null or brand in ('visa', 'mastercard', 'elo', 'amex', 'hipercard', 'diners', 'discover', 'jcb', 'outra'));

alter table public.fin_accounts add column if not exists bank_id text;

alter table public.fin_accounts add column if not exists currency text not null default 'BRL';
alter table public.fin_accounts drop constraint if exists fin_accounts_currency_check;
alter table public.fin_accounts add constraint fin_accounts_currency_check
  check (currency in ('BRL', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'ARS', 'CNY'));

alter table public.fin_transactions add column if not exists currency text not null default 'BRL';
alter table public.fin_transactions drop constraint if exists fin_transactions_currency_check;
alter table public.fin_transactions add constraint fin_transactions_currency_check
  check (currency in ('BRL', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'ARS', 'CNY'));

alter table public.fin_recurring add column if not exists currency text not null default 'BRL';
alter table public.fin_recurring drop constraint if exists fin_recurring_currency_check;
alter table public.fin_recurring add constraint fin_recurring_currency_check
  check (currency in ('BRL', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'ARS', 'CNY'));

alter table public.fin_recurring add column if not exists ends_on date;
alter table public.fin_recurring add column if not exists total_installments smallint;
alter table public.fin_recurring drop constraint if exists fin_recurring_parcelas_check;
alter table public.fin_recurring add constraint fin_recurring_parcelas_check
  check (total_installments is null or (total_installments between 1 and 480));

alter table public.assistant_lessons add column if not exists priority text default 'normal';
alter table public.assistant_lessons drop constraint if exists assistant_lessons_priority_check;
alter table public.assistant_lessons add constraint assistant_lessons_priority_check
  check (priority is null or priority in ('normal', 'alta'));

alter table public.assistant_lessons drop constraint if exists assistant_lessons_scope_check;
alter table public.assistant_lessons add constraint assistant_lessons_scope_check
  check (scope in (
    'geral', 'tarefas', 'lembretes', 'projetos', 'avisos', 'pesquisa',
    'tela', 'imagens', 'financas', 'computador'
  ));
