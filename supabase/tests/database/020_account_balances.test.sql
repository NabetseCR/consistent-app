-- BEHAVIORAL TEST: per-account balances (B2). Each account has a balance on a
-- date (opening_balance on opening_on); account_balances adds every movement
-- from that date on, in the account's own currency, summed in SQL. A transfer
-- records what left and what arrived (to_amount), so it can cross currencies.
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

create function pg_temp.balance(p_account uuid) returns text language sql as $$
  select balance::text from public.account_balances where account_id = p_account
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';

insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Food', 'expense', :'a') returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Salary', 'income', :'a') returning id as salary \gset
insert into public.savings_goals (book_id, name, target_amount, target_date, currency, created_by)
  values (:'book', 'Trip', 1000, '2027-06-01', 'CRC', :'a') returning id as goal \gset
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, created_by)
  values (:'book', 'Car loan', 'loan', 500000, 'CRC', '2026-01-01', :'a') returning id as debt \gset

select pg_temp.act_as(:'a', 'aal2');

-- ---------------------------------------------------------------------------
-- 1. A balance on a date
-- ---------------------------------------------------------------------------
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on)
  values (:'book', 'Colones', 'CRC', 'checking', 100000, '2026-12-01') returning id as crc \gset
insert into public.accounts (book_id, name, currency, kind, opening_balance, opening_on)
  values (:'book', 'Dollars', 'USD', 'savings', 50, '2026-12-01') returning id as usd \gset
select is(pg_temp.balance(:'crc'), '100000.00', 'with no movements, the balance is the one entered');
select lives_ok($$ insert into public.accounts (book_id, name, currency, kind, opening_balance)
  values ((select id from public.books limit 1), 'Card', 'CRC', 'credit', -35000) $$, 'a credit card can start owing (negative)');
select is((select opening_on from public.accounts where name = 'Card'), current_date, 'the date defaults to today');

-- ---------------------------------------------------------------------------
-- 2. Every kind of movement, from that date on
-- ---------------------------------------------------------------------------
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id) values
  (:'book', 'income',  '2026-12-15', 300000, 'CRC', 500, :'salary', :'crc'),
  (:'book', 'expense', '2026-12-02', 20000,  'CRC', 500, :'food', :'crc'),
  (:'book', 'expense', '2026-11-30', 99999,  'CRC', 500, :'food', :'crc'), -- before the balance date: already in it
  (:'book', 'expense', '2026-12-03', 15,     'USD', 1,   :'food', null);   -- no account: moves no balance
select is(pg_temp.balance(:'crc'), '380000.00', 'income adds, expenses subtract, and only from the balance date on');

insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id, goal_id, debt_id) values
  (:'book', 'expense',           '2026-12-04', 10000, 'CRC', 500, :'food', :'crc', :'goal', null),
  (:'book', 'goal_contribution', '2026-12-04', 5000,  'CRC', 500, null,    :'crc', :'goal', null),
  (:'book', 'goal_withdrawal',   '2026-12-05', 2000,  'CRC', 500, null,    :'crc', :'goal', null),
  (:'book', 'debt_payment',      '2026-12-06', 7000,  'CRC', 500, null,    :'crc', null,    :'debt');
select is(pg_temp.balance(:'crc'), '360000.00', 'saving and paying debts leave the account; a goal withdrawal comes back');

-- ---------------------------------------------------------------------------
-- 3. Transfers record both amounts
-- ---------------------------------------------------------------------------
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, account_id, to_account_id, to_amount)
  values (:'book', 'transfer', '2026-12-10', 52000, 'CRC', 520, :'crc', :'usd', 100);
select is(pg_temp.balance(:'crc'), '308000.00', 'a transfer leaves the first account in its currency');
select is(pg_temp.balance(:'usd'), '150.00', 'and arrives in the second in its own currency');
select is((select income::text || ' ' || spent_total::text from public.month_summary where book_id = :'book' and month = '2026-12-01'),
  '600.00 75.00', 'transfers are neither income nor spending (only the CRC food expenses and the USD one count)');

select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, to_account_id)
  values (%L, 'transfer', '2026-12-10', 1, 'CRC', %L, %L) $$, :'book', :'crc', :'usd'), '23514', null, 'a transfer needs the amount that arrived');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id, to_amount)
  values (%L, 'expense', '2026-12-10', 1, 'CRC', %L, %L, 1) $$, :'book', :'food', :'crc'), '23514', null, 'only a transfer has an arrived amount');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, to_account_id, to_amount)
  values (%L, 'transfer', '2026-12-10', 1, 'CRC', %L, %L, 0) $$, :'book', :'crc', :'usd'), '23514', null, 'the arrived amount is positive');

-- ---------------------------------------------------------------------------
-- 4. A movement is in its account's currency
-- ---------------------------------------------------------------------------
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id)
  values (%L, 'expense', '2026-12-10', 5, 'USD', %L, %L) $$, :'book', :'food', :'crc'), '23514', null,
  'an expense in USD from the colones account is refused');
select throws_ok(format($$ update public.accounts set currency = 'EUR' where id = %L $$, :'crc'), '23514', null,
  'an account with movements cannot change currency');
select lives_ok(format($$ update public.accounts set currency = 'EUR' where name = 'Card' and book_id = %L $$, :'book'),
  'an account without movements can');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on)
  values (%L, 'Netflix', 'expense', 10, 'USD', %L, %L, 'months', '2026-12-01') $$, :'book', :'crc', :'food'), '23514', null,
  'recurring items follow the same rule');

-- ---------------------------------------------------------------------------
-- 5. Who sees balances
-- ---------------------------------------------------------------------------
update public.accounts set opening_balance = 200000, opening_on = '2026-12-05' where id = :'crc';
select is(pg_temp.balance(:'crc'), '443000.00', 'changing the balance date recomputes from it');
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.account_balances), 0, 'another owner sees no balances');
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.account_balances), 0, 'without the second factor, nothing');
reset role;
select ok(not has_table_privilege('anon', 'public.account_balances', 'select'), 'anon cannot read balances');
select ok(has_table_privilege('authenticated', 'public.account_balances', 'select')
  and not has_table_privilege('authenticated', 'public.account_balances', 'insert'), 'signed-in users can only read them');

select * from finish();
rollback;
