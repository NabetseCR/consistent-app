-- BEHAVIORAL TEST: record_bank_email logs what a bank email says on its own,
-- and leaves it waiting in bank_inbox whenever it would have to guess.
-- All data is invented.
begin;
select plan(45);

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
-- What the reader sends, with the parts that matter to each test.
create function pg_temp.mail(p_id text, p_amount numeric, p_currency text, p_merchant text, p_on date, p_last4 text,
                             p_kind text default 'expense', p_status text default 'read', p_auto boolean default true,
                             p_owner text default 'a@test.local') returns text language sql as $$
  select result from public.record_bank_email(p_owner, p_id, now(), 'alerts@bank.test', 'Aviso', p_status, p_kind,
    p_amount, p_currency, p_merchant, p_on, p_last4, null, p_auto)
$$;
create function pg_temp.tx(p_id text) returns public.transactions language sql as $$
  select t from public.transactions t join public.bank_emails e on e.id = t.bank_email_id where e.message_id = p_id
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
select id as b_book from public.books where owner_id = :'b' \gset
update public.books set base_currency = 'USD' where id = :'book';
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Checking', 'CRC', 'checking', :'a') returning id as crc \gset
insert into public.account_cards (book_id, account_id, currency, last4, created_by) values
  (:'book', :'crc', 'CRC', '1234', :'a'), (:'book', :'crc', 'CRC', 'sinpe', :'a');
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Groceries', 'expense', :'a') returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Gym', 'expense', :'a') returning id as gym \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Salary', 'income', :'a') returning id as salary \gset

select set_config('role', 'service_role', true);

-- ---------------------------------------------------------------------------
-- 1. No exchange rate: it would have to guess
-- ---------------------------------------------------------------------------
select is(pg_temp.mail('m0', 5000, 'CRC', 'SODA UNO', '2026-06-01', '1234'), 'waiting', 'no exchange rate: it waits');
reset role;
select is((select count(*)::int from public.transactions where book_id = :'book'), 0, 'and logs nothing');
insert into public.fx_rates (book_id, currency, quote, valid_from, created_by) values (:'book', 'CRC', 500, '2026-01-01', :'a');

-- ---------------------------------------------------------------------------
-- 2. A new store is logged as Unsorted
-- ---------------------------------------------------------------------------
select set_config('role', 'service_role', true);
select is(pg_temp.mail('m1', 12500, 'CRC', 'SUPER VERDE #12', '2026-06-10', '1234'), 'unsorted', 'a new store is logged, to be sorted');
reset role;
select is((pg_temp.tx('m1')).amount, 12500.00, 'with the bank''s amount');
select is((pg_temp.tx('m1')).amount_base, 25.00, 'converted with the owner''s rate');
select is((pg_temp.tx('m1')).occurred_on, '2026-06-10'::date, 'on the bank''s date');
select is((pg_temp.tx('m1')).account_id, :'crc'::uuid, 'in the card''s account');
select is((pg_temp.tx('m1')).note, 'SUPER VERDE #12', 'the note says where');
select is((pg_temp.tx('m1')).created_by, :'a'::uuid, 'created for the owner');
select is((select c.system_key || ' ' || c.kind from public.categories c where c.id = (pg_temp.tx('m1')).category_id), 'unsorted expense', 'in the Unsorted category');
select is((select b.target_pct from public.categories c join public.buckets b on b.id = c.bucket_id where c.id = (pg_temp.tx('m1')).category_id),
  0.00, 'whose bucket takes no share of the budget');
select is((select count(*)::int from public.bank_inbox where book_id = :'book'), 1, 'only the one without a rate waits');

select set_config('role', 'service_role', true);
select is(pg_temp.mail('m1', 12500, 'CRC', 'SUPER VERDE #12', '2026-06-10', '1234'), 'duplicate', 'the same email again is ignored');
select is(pg_temp.mail('m2', 3000, 'CRC', 'Super Verde 0047', '2026-06-11', '1234'), 'unsorted', 'the same store, not sorted yet');
select is(pg_temp.mail('m3', 9000, 'CRC', 'TIENDA AZUL', '2026-06-11', '1234'), 'unsorted', 'another store');
select is(pg_temp.mail('m4', 20, 'USD', 'JUEGOS', '2026-06-11', '1234'), 'unsorted', 'a dollars purchase on a colones card is still logged');
select is(pg_temp.mail('m5', 70000, 'CRC', 'PAGO PROYECTO', '2026-06-11', 'sinpe', 'income'), 'unsorted', 'money received');
reset role;
select is((pg_temp.tx('m4')).account_id, null, 'without an account: none of theirs is in dollars');
select is((pg_temp.tx('m5')).account_id, :'crc'::uuid, 'SINPE Móvil goes to the account that receives it');
select is((select c.system_key || ' ' || c.kind from public.categories c where c.id = (pg_temp.tx('m5')).category_id), 'unsorted income', 'as unsorted income');
select is((select count(*)::int from public.categories where book_id = :'book' and system_key = 'unsorted'), 2, 'one Unsorted category per kind, reused');

-- ---------------------------------------------------------------------------
-- 3. Sorting once teaches the store
-- ---------------------------------------------------------------------------
select id as t1 from public.transactions where bank_email_id = (select id from public.bank_emails where message_id = 'm1') \gset
select pg_temp.act_as(:'a', 'aal2');
select is((select string_agg(merchant, ', ' order by amount) from public.bank_to_sort), 'JUEGOS, Super Verde 0047, TIENDA AZUL, SUPER VERDE #12, PAGO PROYECTO', 'the owner sees what to sort');
select throws_ok(format('select public.sort_bank_transaction(%L, %L)', :'t1', :'salary'), '23514', null, 'an expense cannot take an income category');
select is(public.sort_bank_transaction(:'t1', :'food'), 2, 'sorting one sorts every unsorted one of that store');
select is((select count(*)::int from public.bank_to_sort), 3, 'the other stores still wait');
reset role;
select set_config('role', 'service_role', true);
select is(pg_temp.mail('m6', 4000, 'CRC', 'SUPER VERDE 3', '2026-06-12', '1234'), 'logged', 'next time it needs nothing');
reset role;
select is((pg_temp.tx('m6')).category_id, :'food'::uuid, 'with the category learned');

-- ---------------------------------------------------------------------------
-- 4. Already logged by hand, and recurring items
-- ---------------------------------------------------------------------------
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id, created_by)
  values (:'book', 'expense', '2026-06-14', 7777, 'CRC', 500, :'food', :'crc', :'a') returning id as manual \gset
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, created_by)
  values (:'book', 'Gym', 'expense', 11111, 'CRC', :'crc', :'gym', 'months', '2026-01-08', :'a') returning id as item \gset
select set_config('role', 'service_role', true);
select is(pg_temp.mail('m7', 7777, 'CRC', 'FERIA', '2026-06-15', '1234'), 'linked', 'already logged by hand: linked');
select is(pg_temp.mail('m8', 11111, 'CRC', 'GIMNASIO EJEMPLO', '2026-06-09', '1234'), 'logged', 'a recurring payment is recognised');
select is(pg_temp.mail('m9', 11111, 'CRC', 'OTRA TIENDA', '2026-06-09', '1234'), 'unsorted', 'that date is recorded once: the next one is a purchase');
reset role;
select is((pg_temp.tx('m7')).id, :'manual'::uuid, 'the hand-typed one carries the link');
select is((select count(*)::int from public.transactions where book_id = :'book' and amount = 7777), 1, 'and nothing is logged twice');
select is((pg_temp.tx('m8')).recurring_item_id, :'item'::uuid, 'it records the recurring item');
select is((pg_temp.tx('m8')).recurring_due_on, '2026-06-08'::date, 'on its due date');
select is((pg_temp.tx('m8')).category_id, :'gym'::uuid, 'with the item''s category');

-- ---------------------------------------------------------------------------
-- 5. What is never logged
-- ---------------------------------------------------------------------------
select set_config('role', 'service_role', true);
select is(pg_temp.mail('m10', 100, 'CRC', 'X', '2026-06-22', '1234', 'declined', 'ignored'), 'ignored', 'a declined payment');
select is(pg_temp.mail('m11', null, null, null, null, null, null, 'unreadable'), 'waiting', 'an email it could not read');
select is(pg_temp.mail('m12', 100, 'CRC', 'X', '2026-06-22', '1234', p_auto => false), 'waiting', 'an email that did not come through the owner''s own mailbox');
select throws_ok($$select pg_temp.mail('m13', 100, 'CRC', 'X', '2026-06-22', '1234', p_owner => 'nobody@test.local')$$, 'P0002', null, 'an unknown owner');
reset role;
select is((select count(*)::int from public.transactions t join public.bank_emails e on e.id = t.bank_email_id where e.message_id in ('m10', 'm11', 'm12')), 0, 'none of them moved money');

-- ---------------------------------------------------------------------------
-- 6. Privacy
-- ---------------------------------------------------------------------------
select pg_temp.act_as(:'a', 'aal2');
select throws_ok($$select pg_temp.mail('forged', 1, 'CRC', 'X', '2026-06-22', '1234')$$, '42501', null, 'the app cannot pretend to be the bank');
insert into public.finance_reviews (book_id, content) values (:'book', '{"headline": "Fine"}');
select is((select count(*)::int from public.finance_reviews), 1, 'the owner keeps their reviews');
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.bank_to_sort), 0, 'another owner sees nothing to sort');
select is(public.sort_bank_transaction(:'t1', :'food'), 0, 'nor can they sort it');
select is((select count(*)::int from public.finance_reviews), 0, 'nor read the reviews');
reset role;
select * from finish();
rollback;
