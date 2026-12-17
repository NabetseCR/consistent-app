-- BEHAVIORAL TEST: rates are stored as typed ("1 USD = 150 JPY" -> quote 150),
-- and base amounts divide by the quote, so nothing is lost to a rounded inverse.
-- Expand step: the old inverse columns stay in sync for the app until it writes quotes.
begin;
select plan(20);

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

-- 1. Recovering what was typed from an old 6-decimal inverse: the simplest quote that rounds back to it.
select is(private.quote_from_rate(0.006667), 150.000000::numeric, 'recovers 150 from 0.006667 (1 USD = 150 JPY)');
select is(private.quote_from_rate(0.001923), 520.000000::numeric, 'recovers 520 from 0.001923 (1 USD = 520 CRC)');
select is(private.quote_from_rate(0.000250), 4000.000000::numeric, 'recovers 4000 from 0.000250');
select is(private.quote_from_rate(1), 1.000000::numeric, 'a base-currency rate of 1 stays 1');
select is(private.quote_from_rate(1.250000), 0.800000::numeric, 'recovers a quote below 1 (1 USD = 0.8 EUR)');

insert into private.allowed_emails (email) values ('fx@test.local');
select pg_temp.create_user('fx@test.local') as a \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Food', 'expense', :'a')
  returning id as food \gset

-- Everything below runs as the app does: the owner, at aal2. The sync triggers must
-- work without giving app users any access to the private schema.
select pg_temp.act_as(:'a', 'aal2');

-- 2. fx_rates: the app writes the quote; the legacy inverse follows.
insert into public.fx_rates (book_id, currency, quote, valid_from, created_by)
  values (:'book', 'JPY', 150, date '2026-12-01', :'a') returning id as jpy \gset
select is((select rate_to_base from public.fx_rates where id = :'jpy'), 0.006667::numeric, 'fx_rates: rate_to_base follows a typed quote');
-- Today's app still writes only the inverse: the quote is recovered from it.
insert into public.fx_rates (book_id, currency, rate_to_base, valid_from, created_by)
  values (:'book', 'CRC', 0.001923, date '2026-12-01', :'a') returning id as crc \gset
select is((select quote from public.fx_rates where id = :'crc'), 520.000000::numeric, 'fx_rates: a legacy insert gets its quote');
update public.fx_rates set quote = 600 where id = :'crc';
select is((select rate_to_base from public.fx_rates where id = :'crc'), 0.001667::numeric, 'fx_rates: changing the quote updates the inverse');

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
select is((select fx_rate_to_base from public.transactions where id = :'t150'), 0.006667::numeric,
  'transactions: the legacy inverse follows the quote');

-- Today's app: an insert with only the inverse gets its quote, and amount_base uses it.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_rate_to_base, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 1000000, 'CRC', 0.001923, :'food', :'a') returning id as tlegacy \gset
select is((select fx_quote from public.transactions where id = :'tlegacy'), 520.000000::numeric,
  'transactions: a legacy insert gets its quote');
select is((select amount_base from public.transactions where id = :'tlegacy'), 1923.08,
  'transactions: ...and its base amount is exact at that quote');
-- Rows written without any rate (goal withdrawals, debt payments) are in base or their own currency at 1.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 20, 'USD', :'food', :'a') returning id as tbase \gset
select is((select fx_quote from public.transactions where id = :'tbase'), 1.000000::numeric, 'no rate given means a quote of 1');

update public.transactions set fx_quote = 125 where id = :'t150';
select is((select (amount_base, fx_rate_to_base)::text from public.transactions where id = :'t150'), '(1.20,0.008000)',
  'editing the quote re-derives the base amount and the inverse');

-- Invalid rates still fail on the table's check (23514), from either side.
select throws_ok(format($$ insert into public.fx_rates (book_id, currency, quote, valid_from, created_by)
  values (%L, 'EUR', 0, date '2026-12-02', %L) $$, :'book', :'a'), '23514', null, 'a quote of 0 is rejected by the check');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_rate_to_base, category_id, created_by)
  values (%L, 'expense', date '2026-12-05', 5, 'EUR', -1, %L, %L) $$, :'book', :'food', :'a'), '23514', null,
  'a negative legacy rate is rejected by the check');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (%L, 'expense', date '2026-12-05', 5, 'EUR', 0, %L, %L) $$, :'book', :'food', :'a'), '23514', null,
  'a quote of 0 is rejected by the check, never a division by zero');

-- 4. The helper is internal.
select is(has_function_privilege('authenticated', 'private.quote_from_rate(numeric)', 'execute'), false,
  'quote_from_rate is not callable by app users');

select * from finish();
rollback;
