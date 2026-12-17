-- BEHAVIORAL TEST: rates are stored as typed ("1 USD = 150 JPY" -> quote 150),
-- and base amounts divide by the quote, so nothing is lost to a rounded inverse.
begin;
select plan(14);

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

-- 1. Only the typed quote is stored; the lossy inverse and its sync machinery are gone.
select hasnt_column('public', 'fx_rates', 'rate_to_base', 'fx_rates has no inverse rate column');
select hasnt_column('public', 'transactions', 'fx_rate_to_base', 'transactions has no inverse rate column');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname in ('quote_from_rate', 'sync_fx_rate_quote', 'sync_tx_quote')), 0,
  'the expand-step helpers and triggers are dropped');

insert into private.allowed_emails (email) values ('fx@test.local');
select pg_temp.create_user('fx@test.local') as a \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Food', 'expense', :'a')
  returning id as food \gset

-- Everything below runs as the app does: the owner, at aal2.
select pg_temp.act_as(:'a', 'aal2');

-- 2. fx_rates keep the quote exactly as typed.
insert into public.fx_rates (book_id, currency, quote, valid_from, created_by)
  values (:'book', 'JPY', 150, date '2026-12-01', :'a') returning id as jpy \gset
select is((select quote::text from public.fx_rates where id = :'jpy'), '150.000000', 'fx_rates: 1 USD = 150 JPY reads back as 150');

-- 3. transactions: base amounts divide by the typed quote.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 150, 'JPY', 150, :'food', :'a') returning id as t150 \gset
select is((select amount_base from public.transactions where id = :'t150'), 1.00, '150 JPY at 150 is exactly 1.00 USD');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 1000000, 'JPY', 150, :'food', :'a') returning id as tmillion \gset
select is((select amount_base from public.transactions where id = :'tmillion'), 6666.67,
  '1,000,000 JPY at 150 is 6,666.67 USD (the rounded inverse gave 6,667.00)');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 1000000, 'IDR', 16000, :'food', :'a') returning id as tidr \gset
select is((select amount_base from public.transactions where id = :'tidr'), 62.50,
  '1,000,000 IDR at 16,000 is 62.50 USD (the rounded inverse gave 63.00, 0.8% off)');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 1000000, 'CRC', 520, :'food', :'a') returning id as tcrc \gset
select is((select amount_base from public.transactions where id = :'tcrc'), 1923.08,
  '1,000,000 CRC at 520 is 1,923.08 USD (the rounded inverse gave 1,923.00)');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 80, 'EUR', 0.8, :'food', :'a') returning id as teur \gset
select is((select amount_base from public.transactions where id = :'teur'), 100.00, 'a quote below 1: 80 EUR at 0.8 is 100.00 USD');

-- Rows written without a rate (goal withdrawals, debt payments) default to a quote of 1.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 20, 'USD', :'food', :'a') returning id as tbase \gset
select is((select (fx_quote, amount_base)::text from public.transactions where id = :'tbase'), '(1.000000,20.00)',
  'no rate given means a quote of 1');

update public.transactions set fx_quote = 125 where id = :'t150';
select is((select amount_base from public.transactions where id = :'t150'), 1.20, 'editing the quote re-derives the base amount');

-- 4. Invalid quotes fail on the table's checks.
select throws_ok(format($$ insert into public.fx_rates (book_id, currency, quote, valid_from, created_by)
  values (%L, 'EUR', 0, date '2026-12-02', %L) $$, :'book', :'a'), '23514', null, 'fx_rates: a quote of 0 is rejected');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (%L, 'expense', date '2026-12-05', 5, 'EUR', -1, %L, %L) $$, :'book', :'food', :'a'), '23514', null,
  'transactions: a negative quote is rejected');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (%L, 'expense', date '2026-12-05', 5, 'EUR', 0, %L, %L) $$, :'book', :'food', :'a'), '23514', null,
  'transactions: a quote of 0 is rejected, never a division by zero');

select * from finish();
rollback;
