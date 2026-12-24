-- BEHAVIORAL TEST: balances_in_base shows every active account's balance in
-- its own currency and in the book's base currency (at the closest rate), with
-- the total summed in SQL. An account in a currency with no rate at all stays
-- out of the total and is counted apart.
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

-- name|currency|balance|balance_base per account, in creation order, then total and unconverted
create function pg_temp.balances(p_book uuid) returns text language sql as $$
  select string_agg(b.name || '|' || b.currency || '|' || b.balance::text || '|' || coalesce(b.balance_base::text, '-'), '; ')
         || ' = ' || max(b.total)::text || ' (' || max(b.unconverted) || ' unconverted)'
  from public.balances_in_base(p_book) b
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';

select pg_temp.act_as(:'a', 'aal2');
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Needs', 'needs', 50) returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Food', 'expense') returning id as food \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on, created_at) values
  (:'book', 'Dollars', 'USD', 'checking', 100,   '2026-12-01', now() - interval '4 min'),
  (:'book', 'Colones', 'CRC', 'savings',  52000, '2026-12-01', now() - interval '3 min'),
  (:'book', 'Euros',   'EUR', 'savings',  10,    '2026-12-01', now() - interval '2 min'),
  (:'book', 'Card',    'USD', 'credit',   -30,   '2026-12-01', now() - interval '1 min');
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on, archived_at)
  values (:'book', 'Closed', 'USD', 'checking', 999, '2026-12-01', now());
select id as usd from public.accounts where book_id = :'book' and name = 'Dollars' \gset

-- A CRC rate only after today: the closest one still converts.
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'CRC', 520, current_date + 10);

select is(pg_temp.balances(:'book'),
  'Dollars|USD|100.00|100.00; Colones|CRC|52000.00|100.00; Euros|EUR|10.00|-; Card|USD|-30.00|-30.00 = 170.00 (1 unconverted)',
  'each active account in its currency and in base at the closest rate; a card owing counts against the total; '
  || 'no rate at all stays out and is counted apart; archived accounts are left out');

insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'CRC', 500, current_date - 1);
select is((select balance_base::text from public.balances_in_base(:'book') where currency = 'CRC'), '104.00',
  'a rate on or before today wins');

insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id)
  values (:'book', 'expense', '2026-12-10', 25.50, 'USD', 1, :'food', :'usd');
select is((select balance::text || ' ' || total::text from public.balances_in_base(:'book') where currency = 'USD' and balance > 0),
  '74.50 148.50', 'balances follow the account''s movements');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.balances_in_base(:'book')), 0, 'another owner sees nothing of this book');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.balances_in_base(:'book')), 0, 'without the second factor nothing is visible');

select * from finish();
rollback;
