-- Painel de finanças: limite e cor do cartão (a cor é #RRGGBB, usada só na tela).
alter table public.fin_accounts add column if not exists credit_limit_cents bigint check (credit_limit_cents is null or credit_limit_cents >= 0);
alter table public.fin_accounts add column if not exists color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$');
