-- BEHAVIORAL TEST: bank emails wait in bank_inbox until the owner confirms
-- them. Confirming is an ordinary transaction that carries bank_email_id, so
-- deleting it brings the email back. The inbox suggests the account (card
-- digits + currency) and the category (what the owner last chose there).
-- All data is invented.
begin;
select plan(38);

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

-- ---------------------------------------------------------------------------
-- Fixtures: two owners; A has one card with a colones and a dollars account.
-- ---------------------------------------------------------------------------
insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
select id as b_book from public.books where owner_id = :'b' \gset
update public.books set base_currency = 'CRC' where id = :'book';

insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Card CRC', 'CRC', 'credit', :'a') returning id as crc \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Card USD', 'USD', 'credit', :'a') returning id as usd \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'b_book', 'B', 'CRC', 'credit', :'b') returning id as b_acc \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Income', 'other', :'a') returning id as inc \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Groceries', 'expense', :'a') returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Transport', 'expense', :'a') returning id as ride \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'inc', 'Other income', 'income', :'a') returning id as other_inc \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'b_book', 'B needs', 'needs', :'b') returning id as b_needs \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'b_book', :'b_needs', 'B food', 'expense', :'b') returning id as b_food \gset

-- ---------------------------------------------------------------------------
-- 1. Cards point at the account in each currency
-- ---------------------------------------------------------------------------
select pg_temp.act_as(:'a', 'aal2');
select lives_ok(format($$insert into public.account_cards (book_id, account_id, currency, last4)
  values (%L, %L, 'CRC', '1234'), (%L, %L, 'USD', '1234')$$, :'book', :'crc', :'book', :'usd'),
  'one card can have an account per currency');
select throws_ok(format($$insert into public.account_cards (book_id, account_id, currency, last4) values (%L, %L, 'CRC', '1234')$$,
  :'book', :'crc'), '23505', null, 'a card has one account per currency');
select throws_ok(format($$insert into public.account_cards (book_id, account_id, currency, last4) values (%L, %L, 'USD', '9999')$$,
  :'book', :'crc'), '23503', null, 'the currency must be the account''s own');
select throws_ok(format($$insert into public.account_cards (book_id, account_id, currency, last4) values (%L, %L, 'CRC', '12345678')$$,
  :'book', :'crc'), '23514', null, 'only the last 4 digits are ever stored');
select throws_ok(format($$insert into public.account_cards (book_id, account_id, currency, last4) values (%L, %L, 'CRC', '5555')$$,
  :'book', :'b_acc'), '23503', null, 'a card cannot point at another owner''s account');

-- ---------------------------------------------------------------------------
-- 2. The reader (service role) writes emails; the owner cannot forge them
-- ---------------------------------------------------------------------------
select throws_ok(format($$insert into public.bank_emails (book_id, message_id, received_at, sender, status)
  values (%L, 'forged', now(), 'x@bank.test', 'unreadable')$$, :'book'), '42501', null, 'the app cannot insert bank emails');

reset role;
select set_config('role', 'service_role', true);
insert into public.bank_emails (book_id, message_id, received_at, sender, status, kind, amount, currency, merchant, occurred_on, card_last4, category_id) values
  (:'book', 'm1', '2026-06-10 10:00-06', 'alerts@bank.test', 'read', 'expense', 12500, 'CRC', 'SUPER VERDE #12', '2026-06-10', '1234', :'ride'),
  (:'book', 'm2', '2026-06-11 10:00-06', 'alerts@bank.test', 'read', 'expense', 20, 'USD', 'Super  Verde 0047', '2026-06-11', '1234', null),
  (:'book', 'm3', '2026-06-12 10:00-06', 'alerts@bank.test', 'read', 'income', 9000, 'CRC', 'MARIA EJEMPLO', '2026-06-12', '7777', null),
  (:'book', 'm4', '2026-06-13 10:00-06', 'alerts@bank.test', 'ignored', 'declined', 5000, 'CRC', 'TIENDA', '2026-06-13', '1234', null);
insert into public.bank_emails (book_id, message_id, received_at, sender, subject, status) values
  (:'book', 'm5', '2026-06-14 10:00-06', 'alerts@bank.test', 'Aviso', 'unreadable');
select throws_ok(format($$insert into public.bank_emails (book_id, message_id, received_at, sender, status)
  values (%L, 'm1', now(), 'alerts@bank.test', 'unreadable')$$, :'book'), '23505', null, 'the same email never enters twice');
select throws_ok(format($$insert into public.bank_emails (book_id, message_id, received_at, sender, status, kind, currency, occurred_on)
  values (%L, 'bad', now(), 'alerts@bank.test', 'read', 'expense', 'CRC', '2026-06-10')$$, :'book'), '23514', null, 'a read email must have an amount');
select throws_ok(format($$insert into public.bank_emails (book_id, message_id, received_at, sender, status, kind, amount, currency, occurred_on)
  values (%L, 'bad', now(), 'alerts@bank.test', 'read', 'declined', 5, 'CRC', '2026-06-10')$$, :'book'), '23514', null, 'a declined payment is never something to confirm');
reset role;
select is((select merchant_key from public.bank_emails where message_id = 'm1'), 'super verde', 'store numbers and symbols are left out of the key');
select is((select merchant_key from public.bank_emails where message_id = 'm2'), 'super verde', 'the same store written differently has the same key');

select id as m1 from public.bank_emails where message_id = 'm1' \gset
select id as m2 from public.bank_emails where message_id = 'm2' \gset
select id as m3 from public.bank_emails where message_id = 'm3' \gset
select id as m5 from public.bank_emails where message_id = 'm5' \gset

-- ---------------------------------------------------------------------------
-- 3. The inbox and its suggestions
-- ---------------------------------------------------------------------------
select pg_temp.act_as(:'a', 'aal2');
select is((select string_agg(message_id, ' ' order by message_id) from public.bank_emails e join public.bank_inbox i on i.id = e.id),
  'm1 m2 m3 m5', 'waiting: read and unreadable emails, not the declined payment');
select is((select account_id from public.bank_inbox where id = :'m1'), :'crc'::uuid, 'colones purchase: the card''s colones account');
select is((select account_id from public.bank_inbox where id = :'m2'), :'usd'::uuid, 'dollars purchase: the same card''s dollars account');
select is((select account_id from public.bank_inbox where id = :'m3'), null, 'an unknown card suggests no account');
select is((select category_id from public.bank_inbox where id = :'m1'), :'ride'::uuid, 'a new store: the reader''s suggestion');
select is((select category_id from public.bank_inbox where id = :'m2'), null, 'a new store without a suggestion: none');

-- ---------------------------------------------------------------------------
-- 4. Confirming is one ordinary transaction
-- ---------------------------------------------------------------------------
select lives_ok(format($$insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id, bank_email_id)
  values (%L, 'expense', '2026-06-10', 12500, 'CRC', %L, %L, %L)$$, :'book', :'food', :'crc', :'m1'), 'the owner confirms with another category');
select is((select count(*)::int from public.bank_inbox where id = :'m1'), 0, 'a confirmed email leaves the inbox');
select is((select category_id from public.bank_inbox where id = :'m2'), :'food'::uuid, 'the store now suggests what the owner chose');
select throws_ok(format($$insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id, bank_email_id)
  values (%L, 'expense', '2026-06-10', 12500, 'CRC', %L, %L, %L)$$, :'book', :'food', :'crc', :'m1'), '23505', null, 'a double tap cannot log it twice');

update public.transactions set category_id = :'ride' where bank_email_id = :'m1';
select is((select category_id from public.bank_inbox where id = :'m2'), :'ride'::uuid, 'correcting the transaction corrects the suggestion');
update public.categories set archived_at = now() where id = :'ride';
select is((select category_id from public.bank_inbox where id = :'m2'), null, 'an archived category is not suggested');
update public.categories set archived_at = null where id = :'ride';
delete from public.transactions where bank_email_id = :'m1';
select is((select count(*)::int from public.bank_inbox where id = :'m1'), 1, 'deleting the transaction brings the email back');

-- ---------------------------------------------------------------------------
-- 5. Already logged by hand
-- ---------------------------------------------------------------------------
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id)
  values (:'book', 'expense', '2026-06-09', 12500, 'CRC', :'food', :'crc') returning id as manual \gset
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id)
  values (:'book', 'income', '2026-06-10', 12500, 'CRC', :'other_inc', :'crc');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id)
  values (:'book', 'expense', '2026-06-20', 20, 'USD', :'food', :'usd');
select is((select match_id from public.bank_inbox where id = :'m1'), :'manual'::uuid, 'same amount out, a day apart: probably already logged');
select is((select match_id from public.bank_inbox where id = :'m2'), null, 'the same amount 9 days later is another purchase');
update public.transactions set bank_email_id = :'m1' where id = :'manual';
select is((select count(*)::int from public.bank_inbox where id = :'m1'), 0, 'linking the existing transaction settles the email');
select is((select count(*)::int from public.transactions where amount = 12500 and kind = 'expense'), 1, 'and logs nothing twice');

-- ---------------------------------------------------------------------------
-- 6. Dismissing, and what the owner may change
-- ---------------------------------------------------------------------------
update public.bank_emails set dismissed_at = now() where id = :'m5';
select is((select count(*)::int from public.bank_inbox where id = :'m5'), 0, 'a dismissed email leaves the inbox');
update public.bank_emails set dismissed_at = null where id = :'m5';
select is((select count(*)::int from public.bank_inbox where id = :'m5'), 1, 'and can be brought back');
select throws_ok(format('update public.bank_emails set amount = 1 where id = %L', :'m1'), '42501', null, 'what the bank said cannot be edited');
select throws_ok(format('delete from public.bank_emails where id = %L', :'m1'), '42501', null, 'nor deleted: the script would send it again');

-- ---------------------------------------------------------------------------
-- 7. Privacy
-- ---------------------------------------------------------------------------
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.bank_inbox), 0, 'without the second factor: nothing');
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.bank_emails), 0, 'another owner sees no emails');
select is((select count(*)::int from public.bank_inbox), 0, 'nor the inbox');
select is((select count(*)::int from public.account_cards), 0, 'nor the cards');
select throws_ok(format($$insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, bank_email_id, category_id)
  values (%L, 'expense', '2026-06-12', 9000, 'CRC', %L, %L, %L)$$, :'b_book', :'b_acc', :'m3', :'b_food'), '23503', null, 'nor can they link to one');
reset role;
select set_config('role', 'anon', true);
select throws_ok('select * from public.bank_inbox', '42501', null, 'signed out: no access');
reset role;

select * from finish();
rollback;
