-- BEHAVIORAL TEST: balance_projection starts from today's total balance
-- (balances_in_base) and adds the recurring items still to come, month by
-- month: income in, everything else out, transfers ignored (money stays in
-- the accounts). Confirmed and skipped dates, paused items and dates before
-- today are left out. Items convert at today's closest rate; one with no rate
-- at all is left out and counted apart. Every sum is computed in SQL.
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

-- k: +income -outflow = balance per month (k months from now), then start and unconverted
create function pg_temp.projection(p_book uuid, p_months int) returns text language sql as $$
  select string_agg(((extract(year from p.month) - extract(year from current_date)) * 12
                     + extract(month from p.month) - extract(month from current_date))::text
                    || ': +' || p.income || ' -' || p.outflow || ' = ' || p.balance, '; ' order by p.month)
         || ' from ' || max(p.start_balance) || ' (' || max(p.unconverted) || ' unconverted)'
  from public.balance_projection(p_book, p_months) p
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';
select (date_trunc('month', current_date) + interval '1 month')::date as m1 \gset

select pg_temp.act_as(:'a', 'aal2');
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Needs', 'needs', 50) returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Rent', 'expense') returning id as rent \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Salary', 'income') returning id as salary \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on)
  values (:'book', 'Checking', 'USD', 'checking', 1000, current_date - 30) returning id as usd \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on)
  values (:'book', 'Savings', 'USD', 'savings', 0, current_date - 30) returning id as usd2 \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on)
  values (:'book', 'Colones', 'CRC', 'checking', 0, current_date - 30) returning id as crc \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on)
  values (:'book', 'Euros', 'EUR', 'checking', 0, current_date - 30) returning id as eur \gset
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'CRC', 520, current_date - 30);

select is(pg_temp.projection(:'book', 2), '0: +0.00 -0.00 = 1000.00; 1: +0.00 -0.00 = 1000.00 from 1000.00 (1 unconverted)',
  'with nothing recurring the balance stays where it is, month by month');

insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on) values
  (:'book', 'Salary',  'income',  2000, 'USD', :'usd', :'salary', 'months', :'m1'),
  (:'book', 'Rent',    'expense', 800,  'USD', :'usd', :'rent',   'months', :'m1'::date + 4),
  (:'book', 'Netflix', 'expense', 5200, 'CRC', :'crc', :'rent',   'months', :'m1');
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, ends_on)
  values (:'book', 'Gym', 'expense', 30, 'USD', :'usd', :'rent', 'months', :'m1', :'m1'::date + 20);
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, paused)
  values (:'book', 'Paused', 'expense', 999, 'USD', :'usd', :'rent', 'months', :'m1', true);
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, to_account_id, freq, starts_on)
  values (:'book', 'To savings', 'transfer', 500, 'USD', :'usd', :'usd2', 'months', :'m1');
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on)
  values (:'book', 'Euro thing', 'expense', 50, 'EUR', :'eur', :'rent', 'months', :'m1');
-- A date before today is not projected, even when it was never confirmed.
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, ends_on)
  values (:'book', 'Old', 'expense', 70, 'USD', :'usd', :'rent', 'days', current_date - 3, current_date - 1);
-- Rent's first date is skipped.
insert into public.recurring_skips (book_id, item_id, due_on)
  select :'book', id, :'m1'::date + 4 from public.recurring_items where book_id = :'book' and name = 'Rent';

select is(pg_temp.projection(:'book', 3),
  '0: +0.00 -0.00 = 1000.00; 1: +2000.00 -40.00 = 2960.00; 2: +2000.00 -810.00 = 4150.00 from 1000.00 (2 unconverted)',
  'income in and spending out at today''s rate; skipped, paused, ended, past and transfer dates are left out; '
  || 'an item with no rate is counted apart');

-- Confirming Salary's first date posts it now: the balance has it and the projection drops it.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id, recurring_item_id, recurring_due_on)
  select :'book', 'income', current_date, 2000, 'USD', :'salary', :'usd', id, :'m1'
  from public.recurring_items where book_id = :'book' and name = 'Salary';
select is(pg_temp.projection(:'book', 2), '0: +0.00 -0.00 = 3000.00; 1: +0.00 -40.00 = 2960.00 from 3000.00 (2 unconverted)',
  'a confirmed date is in today''s balance, not projected again');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.balance_projection(:'book', 3)), 0, 'another owner sees nothing of this book');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.balance_projection(:'book', 3)), 0, 'without the second factor nothing is visible');

select * from finish();
rollback;
