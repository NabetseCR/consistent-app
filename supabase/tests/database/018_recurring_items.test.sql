-- BEHAVIORAL TEST: recurring items (salary, rent, subscriptions, loan payments)
-- are suggested on their due dates and only become money when the owner
-- confirms them. A confirmed date is the transaction that carries the link, so
-- confirming is one atomic insert, and deleting that transaction makes the date
-- due again. Skipped dates are recorded separately.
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

-- Dates as one comparable string.
create function pg_temp.dates(p_freq text, p_every int, p_starts date, p_ends date, p_from date, p_to date)
returns text language sql as $$
  select coalesce(string_agg(d::text, ' ' order by d), '')
  from public.recurrence_dates(p_freq, p_every, p_starts, p_ends, p_from, p_to) d
$$;

-- ---------------------------------------------------------------------------
-- 1. The rules
-- ---------------------------------------------------------------------------
select is(pg_temp.dates('months', 1, '2026-01-01', null, '2026-01-01', '2026-04-30'),
  '2026-01-01 2026-02-01 2026-03-01 2026-04-01', 'monthly on the 1st');
select is(pg_temp.dates('months', 1, '2026-01-31', null, '2026-01-01', '2026-04-30'),
  '2026-01-31 2026-02-28 2026-03-31 2026-04-30', 'monthly on the 31st falls on the last day of shorter months, without drifting');
select is(pg_temp.dates('months', 1, '2028-01-31', null, '2028-02-01', '2028-02-29'),
  '2028-02-29', 'monthly on the 31st in a leap February is the 29th');
select is(pg_temp.dates('weeks', 2, '2026-12-04', null, '2026-12-01', '2027-01-15'),
  '2026-12-04 2026-12-18 2027-01-01 2027-01-15', 'every 2 weeks (haircut)');
select is(pg_temp.dates('months', 3, '2026-01-15', null, '2026-01-01', '2026-12-31'),
  '2026-01-15 2026-04-15 2026-07-15 2026-10-15', 'every 3 months (dental cleaning)');
select is(pg_temp.dates('years', 1, '2024-02-29', null, '2025-01-01', '2028-12-31'),
  '2025-02-28 2026-02-28 2027-02-28 2028-02-29', 'yearly (marchamo), a Feb 29 start falls on Feb 28 in common years');
select is(pg_temp.dates('days', 10, '2026-12-01', null, '2026-12-01', '2026-12-31'),
  '2026-12-01 2026-12-11 2026-12-21 2026-12-31', 'every 10 days');
select is(pg_temp.dates('semimonthly', 1, '2026-01-01', null, '2026-02-01', '2026-03-31'),
  '2026-02-15 2026-02-28 2026-03-15 2026-03-31', 'quincena: the 15th and the last day of each month');
select is(pg_temp.dates('semimonthly', 1, '2026-12-20', null, '2026-12-01', '2027-01-31'),
  '2026-12-31 2027-01-15 2027-01-31', 'quincena: nothing before the start date');
select is(pg_temp.dates('months', 1, '2026-01-10', '2026-03-10', '2026-01-01', '2026-12-31'),
  '2026-01-10 2026-02-10 2026-03-10', 'nothing after the end date');
select is(pg_temp.dates('weeks', 1, '2020-01-03', null, '2026-12-01', '2026-12-31'),
  '2026-12-04 2026-12-11 2026-12-18 2026-12-25', 'a window long after the start stays on the original weekday');
select is(pg_temp.dates('months', 1, '2027-01-01', null, '2026-12-01', '2026-12-31'),
  '', 'nothing before an item starts');

-- ---------------------------------------------------------------------------
-- Fixtures: two owners, one book each.
-- ---------------------------------------------------------------------------
insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
select id as b_book from public.books where owner_id = :'b' \gset
update public.books set base_currency = 'CRC' where id = :'book';

insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Bank', 'CRC', 'checking', :'a')
  returning id as bank \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Savings', 'CRC', 'savings', :'a')
  returning id as sav \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'b_book', 'B bank', 'CRC', 'checking', :'b')
  returning id as b_bank \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'b_book', 'B income', 'other', :'b') returning id as b_inc \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'b_book', :'b_inc', 'B salary', 'income', :'b')
  returning id as b_salary_cat \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Income', 'other', :'a') returning id as inc \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Rent', 'expense', :'a')
  returning id as rent_cat \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'inc', 'Salary', 'income', :'a')
  returning id as salary_cat \gset
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, installment_amount, created_by)
  values (:'book', 'Car loan', 'loan', 5000000, 'CRC', date '2026-01-01', 200000, :'a') returning id as debt \gset
insert into public.savings_goals (book_id, name, target_amount, target_date, currency, created_by)
  values (:'book', 'Emergency', 900000, date '2027-06-01', 'CRC', :'a') returning id as goal \gset

select pg_temp.act_as(:'a', 'aal2');

-- ---------------------------------------------------------------------------
-- 2. Every kind of money movement can recur
-- ---------------------------------------------------------------------------
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on)
  values (:'book', 'Salary', 'income', 600000, 'CRC', :'bank', :'salary_cat', 'semimonthly', date '2026-12-01')
  returning id as salary \gset
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on)
  values (:'book', 'Rent', 'expense', 250000, 'CRC', :'bank', :'rent_cat', 'months', date '2026-12-01')
  returning id as rent \gset
select lives_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, debt_id, freq, starts_on)
  values (%L, 'Car loan', 'debt_payment', 200000, 'CRC', %L, %L, 'months', date '2026-12-05') $$, :'book', :'bank', :'debt'),
  'a debt payment can recur');
select lives_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, debt_id, freq, starts_on)
  values (%L, 'Car (linked)', 'expense', 200000, 'CRC', %L, %L, %L, 'months', date '2026-12-05') $$, :'book', :'bank', :'rent_cat', :'debt'),
  'an expense linked to a debt can recur, as transactions allow');
select lives_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, goal_id, freq, starts_on)
  values (%L, 'Save', 'goal_contribution', 50000, 'CRC', %L, %L, 'months', date '2026-12-01') $$, :'book', :'bank', :'goal'),
  'a goal contribution can recur');
select lives_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, to_account_id, freq, starts_on)
  values (%L, 'To savings', 'transfer', 100000, 'CRC', %L, %L, 'semimonthly', date '2026-12-01') $$, :'book', :'bank', :'sav'),
  'a transfer between accounts can recur');

-- ---------------------------------------------------------------------------
-- 3. Items are checked like the transactions they become
-- ---------------------------------------------------------------------------
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, every, starts_on)
  values (%L, 'x', 'income', 1, 'CRC', %L, %L, 'semimonthly', 2, current_date) $$, :'book', :'bank', :'salary_cat'),
  '23514', null, 'the quincena has no interval: every must be 1');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, every, starts_on)
  values (%L, 'x', 'income', 1, 'CRC', %L, %L, 'months', 0, current_date) $$, :'book', :'bank', :'salary_cat'),
  '23514', null, 'every must be at least 1');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, ends_on)
  values (%L, 'x', 'income', 1, 'CRC', %L, %L, 'months', date '2026-12-10', date '2026-12-01') $$, :'book', :'bank', :'salary_cat'),
  '23514', null, 'an item cannot end before it starts');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, category_id, freq, starts_on)
  values (%L, 'x', 'expense', 1, 'CRC', %L, 'months', current_date) $$, :'book', :'rent_cat'),
  '23502', null, 'an item needs an account, so balances can follow it');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, freq, starts_on)
  values (%L, 'x', 'expense', 1, 'CRC', %L, 'months', current_date) $$, :'book', :'bank'),
  '23514', null, 'income and expenses need a category');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, freq, starts_on)
  values (%L, 'x', 'debt_payment', 1, 'CRC', %L, 'months', current_date) $$, :'book', :'bank'),
  '23514', null, 'a debt payment needs a debt');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, to_account_id, freq, starts_on)
  values (%L, 'x', 'transfer', 1, 'CRC', %L, %L, 'months', current_date) $$, :'book', :'bank', :'bank'),
  '23514', null, 'a transfer needs two different accounts');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, to_account_id, freq, starts_on)
  values (%L, 'x', 'expense', 1, 'CRC', %L, %L, %L, 'months', current_date) $$, :'book', :'bank', :'rent_cat', :'sav'),
  '23514', null, 'only a transfer has a destination account');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, goal_id, freq, starts_on)
  values (%L, 'x', 'income', 1, 'CRC', %L, %L, %L, 'months', current_date) $$, :'book', :'bank', :'salary_cat', :'goal'),
  '23514', null, 'links follow the transaction rules: income cannot fund a goal');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, debt_id, freq, starts_on)
  values (%L, 'x', 'debt_payment', 1, 'USD', %L, %L, 'months', current_date) $$, :'book', :'bank', :'debt'),
  '23514', null, 'a debt payment is in the debt currency');
select throws_ok(format($$ insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on)
  values (%L, 'x', 'expense', 1, 'CRC', %L, %L, 'monthly', current_date) $$, :'book', :'bank', :'rent_cat'),
  '23514', null, 'only known frequencies');

-- ---------------------------------------------------------------------------
-- 4. The schedule: due, confirmed, skipped
-- ---------------------------------------------------------------------------
create function pg_temp.status(p_item uuid, p_on date) returns text language sql as $$
  select coalesce(status, 'due') from public.recurring_schedule(p_on, p_on) where item_id = p_item and due_on = p_on
$$;

select is((select string_agg(due_on::text, ' ' order by due_on) from public.recurring_schedule('2026-12-01', '2026-12-31')
  where item_id = :'salary'), '2026-12-15 2026-12-31', 'the schedule lists the salary on its two December dates');
select is(pg_temp.status(:'rent', '2026-12-01'), 'due', 'rent on Dec 1 is due until it is confirmed or skipped');

-- Confirming is the transaction itself, carrying the link (the amount can differ).
insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, category_id,
    recurring_item_id, recurring_due_on)
  values (:'book', 'expense', date '2026-12-02', 255000, 'CRC', :'bank', :'rent_cat', :'rent', date '2026-12-01')
  returning id as rent_tx \gset
select is((select (status, transaction_id)::text from public.recurring_schedule('2026-12-01', '2026-12-01') where item_id = :'rent'),
  format('(confirmed,%s)', :'rent_tx'), 'a linked transaction confirms that date');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, category_id,
    recurring_item_id, recurring_due_on)
  values (%L, 'expense', date '2026-12-03', 1, 'CRC', %L, %L, %L, date '2026-12-01') $$, :'book', :'bank', :'rent_cat', :'rent'),
  '23505', null, 'a date cannot be confirmed twice');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, category_id,
    recurring_item_id)
  values (%L, 'expense', date '2026-12-03', 1, 'CRC', %L, %L, %L) $$, :'book', :'bank', :'rent_cat', :'rent'),
  '23514', null, 'a link names the date it confirms');

delete from public.transactions where id = :'rent_tx';
select is(pg_temp.status(:'rent', '2026-12-01'), 'due', 'deleting the transaction makes that date due again');

insert into public.recurring_skips (book_id, item_id, due_on) values (:'book', :'salary', date '2026-12-15');
select is(pg_temp.status(:'salary', '2026-12-15'), 'skipped', 'a skipped date is no longer due');
select throws_ok(format($$ insert into public.recurring_skips (book_id, item_id, due_on) values (%L, %L, date '2026-12-15') $$,
  :'book', :'salary'), '23505', null, 'a date is skipped once');
delete from public.recurring_skips where item_id = :'salary' and due_on = '2026-12-15';
select is(pg_temp.status(:'salary', '2026-12-15'), 'due', 'undoing a skip makes the date due again');

update public.recurring_items set paused = true where id = :'rent';
select is((select count(*)::int from public.recurring_schedule('2026-12-01', '2026-12-31') where item_id = :'rent'), 0,
  'a paused item suggests nothing');
update public.recurring_items set paused = false where id = :'rent';

select lives_ok($$ select * from public.recurring_schedule('2026-01-01', '2028-01-02') $$,
  'a two-year window (731 days) is allowed');
select throws_ok($$ select * from public.recurring_schedule('2026-01-01', '2028-01-03') $$, '22023', null,
  'a longer window is rejected');

-- Deleting an item keeps the money that really moved; only the link goes.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, category_id,
    recurring_item_id, recurring_due_on)
  values (:'book', 'income', date '2026-12-31', 600000, 'CRC', :'bank', :'salary_cat', :'salary', date '2026-12-31')
  returning id as pay_tx \gset
delete from public.recurring_items where id = :'salary';
select is((select (amount, recurring_item_id is null)::text from public.transactions where id = :'pay_tx'), '(600000.00,t)',
  'deleting an item keeps its transactions and unlinks them');

-- ---------------------------------------------------------------------------
-- 5. Each owner sees only their own, and only at aal2
-- ---------------------------------------------------------------------------
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.recurring_items), 0, 'another owner sees none of the items');
select is((select count(*)::int from public.recurring_schedule('2026-12-01', '2026-12-31')), 0,
  'another owner sees nothing in the schedule');
select throws_ok(format($$ insert into public.recurring_skips (book_id, item_id, due_on) values (%L, %L, date '2026-12-01') $$,
  :'b_book', :'rent'), '23503', null, 'another owner cannot skip a date of an item in someone else''s book');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id,
    category_id, recurring_item_id, recurring_due_on)
  values (%L, 'income', current_date, 1, 'CRC', %L, %L, %L, date '2026-12-01') $$, :'b_book', :'b_bank', :'b_salary_cat', :'rent'),
  '23503', null, 'a transaction cannot point at an item in another book');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.recurring_items), 0, 'without the second factor the owner sees nothing');

select * from finish();
rollback;
