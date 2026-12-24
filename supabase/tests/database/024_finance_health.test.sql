-- BEHAVIORAL TEST: finance_health gives the book's health numbers in base
-- currency, all computed in SQL:
--   net worth      = active account balances - remaining active debts
--   savings rate   = (income - expenses - debt payments) / income
--   debt load      = debt payments / income
--   emergency fund = liquid balances (not credit) / average monthly spending
-- "6 months" is the six complete months before this one.
begin;
select plan(5);

create function pg_temp.create_user(p_email text) returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '{}', '{}', now(), now());
  return uid;
end $$;

create function pg_temp.act_as(p_uid uuid, p_aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function pg_temp.health(p_book uuid) returns text language sql as $$
  select 'net ' || h.balances_total || ' - ' || h.debts_total || ' = ' || h.net_worth
      || ' (' || h.unconverted || ' unconverted)'
      || ' | month ' || h.income_month || ' kept ' || h.kept_month || ' ' || coalesce(h.savings_rate_month || '%', '-')
      || ' debt ' || h.debt_paid_month || ' ' || coalesce(h.debt_pct_month || '%', '-')
      || ' | 6m ' || h.income_6m || ' kept ' || h.kept_6m || ' ' || coalesce(h.savings_rate_6m || '%', '-')
      || ' debt ' || h.debt_paid_6m || ' ' || coalesce(h.debt_pct_6m || '%', '-')
      || ' | liquid ' || h.liquid || ' / ' || h.monthly_spending || ' = '
      || coalesce(h.emergency_months::text, '-') || ' months'
  from public.finance_health(p_book) h
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
select id as book_b from public.books where owner_id = :'b' \gset
update public.books set base_currency = 'USD' where id in (:'book', :'book_b');
select date_trunc('month', current_date)::date as m0 \gset

select pg_temp.act_as(:'b', 'aal2');
select is(pg_temp.health(:'book_b'),
  'net 0.00 - 0.00 = 0.00 (0 unconverted) | month 0.00 kept 0.00 - debt 0.00 - '
  || '| 6m 0.00 kept 0.00 - debt 0.00 - | liquid 0.00 / 0.00 = - months',
  'an empty book has zeros, and no rate where there is nothing to divide by');

select pg_temp.act_as(:'a', 'aal2');
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Needs', 'needs', 50) returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Food', 'expense') returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Salary', 'income') returning id as salary \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on) values
  (:'book', 'Checking', 'USD', 'checking', 1000,   :'m0'::date - 365),
  (:'book', 'Colones',  'CRC', 'savings',  520000, :'m0'::date - 365),
  (:'book', 'Card',     'USD', 'credit',   -200,   :'m0'::date - 365);
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on, archived_at)
  values (:'book', 'Closed', 'USD', 'checking', 999, :'m0'::date - 365, now());
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'CRC', 520, current_date - 30);
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on)
  values (:'book', 'Car loan', 'loan', 5000, 'USD', :'m0'::date - 365) returning id as car \gset
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on)
  values (:'book', 'Euro loan', 'loan', 100, 'EUR', :'m0'::date - 365);
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, archived_at)
  values (:'book', 'Old loan', 'loan', 777, 'USD', :'m0'::date - 365, now());

insert into public.savings_goals (book_id, name, target_amount, target_date, currency)
  values (:'book', 'Trip', 1000, current_date + 365, 'USD') returning id as trip \gset

-- This month: 2000 in, 1200 spent, 300 + 100 to the car loan (a payment and
-- an expense linked to the debt), and 50 into a goal (saved, not spent).
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, debt_id, goal_id) values
  (:'book', 'income',       :'m0', 2000, 'USD', :'salary', null,   null),
  (:'book', 'expense',      :'m0', 1200, 'USD', :'food',   null,   null),
  (:'book', 'debt_payment', :'m0', 300,  'USD', null,      :'car', null),
  (:'book', 'expense',      :'m0', 100,  'USD', :'food',   :'car', null),
  (:'book', 'expense',      :'m0', 50,   'USD', :'food',   null,   :'trip');
-- Each of the six months before: 2000 in, 1000 spent, 300 to the car loan.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, debt_id)
select :'book', k.kind, (:'m0'::date - make_interval(months => n))::date + 4, k.amount, 'USD', k.category_id, k.debt_id
from generate_series(1, 6) n
cross join (values ('income', 2000, :'salary'::uuid, null::uuid),
                   ('expense', 1000, :'food'::uuid, null::uuid),
                   ('debt_payment', 300, null::uuid, :'car'::uuid)) k(kind, amount, category_id, debt_id);
-- Seven months ago is outside the window.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id)
  values (:'book', 'expense', (:'m0'::date - interval '7 months')::date + 4, 9999, 'USD', :'food');

select is(pg_temp.health(:'book'),
  'net 1800.00 - 2800.00 = -1000.00 (1 unconverted) '
  || '| month 2000.00 kept 400.00 20.00% debt 400.00 20.00% '
  || '| 6m 12000.00 kept 4200.00 35.00% debt 1800.00 15.00% '
  || '| liquid 2000.00 / 1300.00 = 1.5 months',
  'net worth leaves out archived accounts and debts and counts a debt with no rate apart; '
  || 'an expense linked to a debt is a debt payment and one linked to a goal is kept; '
  || 'rates come from income; the emergency fund uses liquid accounts only over the six complete months');

insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'EUR', 0.5, current_date - 1);
select is((select debts_total::text || ' ' || unconverted from public.finance_health(:'book')), '3000.00 0',
  'a debt in another currency converts at the closest rate');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.finance_health(:'book')), 0, 'another owner sees nothing of this book');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.finance_health(:'book')), 0, 'without the second factor nothing is visible');

select * from finish();
rollback;
