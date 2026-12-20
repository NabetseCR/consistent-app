-- BEHAVIORAL TEST: the budget from expected income (B3). A month's expected
-- income is what was recorded plus the recurring income still to come, in the
-- base currency. Each expense category may keep a share of income (plan_pct),
-- and a month's plan is filled as expected income x share, summed in SQL.
begin;
select plan(21);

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

create function pg_temp.expected(p_book uuid) returns text language sql as $$
  select recorded::text || ' + ' || upcoming::text || ' = ' || expected::text || ' (' || unconverted || ' unconverted)'
  from public.expected_income(p_book, '2026-12-01')
$$;

create function pg_temp.planned(p_book uuid, p_category uuid) returns text language sql as $$
  select bl.planned_amount::text from public.budget_lines bl
  join public.budgets b on b.id = bl.budget_id
  where b.book_id = p_book and b.month = '2026-12-01' and bl.category_id = p_category
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';

select pg_temp.act_as(:'a', 'aal2');
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Needs', 'needs', 50) returning id as needs \gset
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Wants', 'wants', 30) returning id as wants \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Salary', 'income') returning id as salary \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Food', 'expense') returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Rent', 'expense') returning id as rent \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'wants', 'Fun', 'expense') returning id as fun \gset
insert into public.categories (book_id, bucket_id, name, kind, archived_at)
  values (:'book', :'needs', 'Old', 'expense', now()) returning id as old \gset
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Colones', 'CRC', 'checking') returning id as crc \gset
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Dollars', 'USD', 'savings') returning id as usd \gset
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Euros', 'EUR', 'savings') returning id as eur \gset
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'CRC', 520, '2026-12-01');

-- ---------------------------------------------------------------------------
-- 1. Expected income: recurring income dates in the month, in base currency
-- ---------------------------------------------------------------------------
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, paused) values
  (:'book', 'Salary',    'income',  520000, 'CRC', :'crc', :'salary', 'semimonthly', '2026-01-15', false), -- Dec 15 and 31
  (:'book', 'Freelance', 'income',  300,    'USD', :'usd', :'salary', 'months',      '2026-01-05', false), -- Dec 5
  (:'book', 'Bonus',     'income',  100,    'EUR', :'eur', :'salary', 'months',      '2026-01-10', false), -- no EUR rate
  (:'book', 'Side gig',  'income',  999,    'USD', :'usd', :'salary', 'months',      '2026-01-01', true),  -- paused
  (:'book', 'Rent',      'expense', 250000, 'CRC', :'crc', :'rent',   'months',      '2026-01-01', false); -- not income
select id as salary_item from public.recurring_items where book_id = :'book' and name = 'Salary' \gset

select is(pg_temp.expected(:'book'), '0.00 + 2300.00 = 2300.00 (1 unconverted)',
  'each income date converts at its rate; paused items, expenses and dates with no rate stay out');

insert into public.recurring_skips (book_id, item_id, due_on) values (:'book', :'salary_item', '2026-12-31');
select is(pg_temp.expected(:'book'), '0.00 + 1300.00 = 1300.00 (1 unconverted)', 'a skipped date is not expected');

insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id, recurring_item_id, recurring_due_on)
  values (:'book', 'income', '2026-12-15', 530000, 'CRC', 520, :'salary', :'crc', :'salary_item', '2026-12-15');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id)
  values (:'book', 'income', '2026-12-20', 50, 'USD', 1, :'salary', :'usd');
select is(pg_temp.expected(:'book'), '1069.23 + 300.00 = 1369.23 (1 unconverted)',
  'recorded income counts as recorded (the real amount, and income that never repeats); only unrecorded dates are still to come');
select is((select expected::text from public.expected_income(:'book', '2026-12-17')), '1369.23', 'any day picks its month');

select pg_temp.act_as(:'b', 'aal2');
select is(pg_temp.expected(:'book'), '0.00 + 0.00 = 0.00 (0 unconverted)', 'another owner sees nothing of this book');
select pg_temp.act_as(:'a', 'aal2');

-- ---------------------------------------------------------------------------
-- 2. The template: a share of income per expense category
-- ---------------------------------------------------------------------------
select throws_ok(format($$ update public.categories set plan_pct = 10 where id = %L $$, :'salary'),
  '23514', null, 'only expense categories take a share of income');
select throws_ok(format($$ update public.categories set plan_pct = 100.01 where id = %L $$, :'food'),
  '23514', null, 'a share is at most 100%');
update public.categories set plan_pct = 10 where id = :'food';
update public.categories set plan_pct = 25 where id = :'rent';
update public.categories set plan_pct = 5 where id = :'old';
select is((select plan_pct::text from public.categories where id = :'rent'), '25.00', 'a category keeps its share');

-- ---------------------------------------------------------------------------
-- 3. Filling the month from the template
-- ---------------------------------------------------------------------------
select lives_ok(format($$ select public.plan_from_template(%L, '2026-12-17') $$, :'book'), 'the month is planned from the template');
select is(pg_temp.planned(:'book', :'food'), '136.92', 'each line is expected income x share, rounded to cents');
select is(pg_temp.planned(:'book', :'rent'), '342.31', 'another category with its own share');
select is(pg_temp.planned(:'book', :'old'), null, 'archived categories are left out');
select is(pg_temp.planned(:'book', :'fun'), null, 'categories with no share are left out');

update public.budget_lines set planned_amount = 200 where category_id = :'food';
insert into public.budget_lines (book_id, budget_id, category_id, planned_amount)
  select :'book', id, :'fun', 50 from public.budgets where book_id = :'book' and month = '2026-12-01';
select public.plan_from_template(:'book', '2026-12-01');
select is(pg_temp.planned(:'book', :'food') || ' ' || pg_temp.planned(:'book', :'fun'), '136.92 50.00',
  'filling again resets template categories and keeps lines planned by hand');
select is((select count(*)::int from public.budgets where book_id = :'book'), 1, 'the month keeps a single budget');

-- ---------------------------------------------------------------------------
-- 4. Bucket shares against expected income
-- ---------------------------------------------------------------------------
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id)
  values (:'book', 'expense', '2026-12-08', 100, 'USD', 1, :'food', :'usd');
select is((select target_pct::text || ' ' || planned_pct::text || ' ' || spent_pct::text
           from public.budget_shares(:'book', '2026-12-01') where bucket_id = :'needs'),
  '50.00 35.0 7.3', 'a bucket plans and spends shares of expected income');
select is((select planned_pct::text from public.budget_shares(:'book', '2026-12-01') where bucket_id = :'wants'),
  '3.7', 'every bucket gets a row');
select is((select count(*)::int from public.budget_shares(:'book', '2025-06-01') where planned_pct is null),
  2, 'with nothing expected the shares are null, not a division by zero');

-- ---------------------------------------------------------------------------
-- 5. Income still to come uses the closest rate: rates are added on the day,
--    after dates earlier in the month
-- ---------------------------------------------------------------------------
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Pounds', 'GBP', 'savings') returning id as gbp \gset
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on)
  values (:'book', 'Rent in', 'income', 100, 'GBP', :'gbp', :'salary', 'months', '2026-01-03'); -- Dec 3
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'GBP', 0.9, '2027-02-01'), (:'book', 'GBP', 0.8, '2027-01-01');
select is(pg_temp.expected(:'book'), '1069.23 + 425.00 = 1494.23 (1 unconverted)',
  'with no rate on or before a date, the first rate after it converts it (100 GBP at 0.8)');
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'GBP', 0.5, '2026-11-01');
select is(pg_temp.expected(:'book'), '1069.23 + 500.00 = 1569.23 (1 unconverted)',
  'a rate on or before the date still wins');

select pg_temp.act_as(:'b', 'aal2');
select throws_ok(format($$ select public.plan_from_template(%L, '2026-12-01') $$, :'book'),
  '42501', null, 'another owner cannot plan this book');

select * from finish();
rollback;
