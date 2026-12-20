-- BEHAVIORAL TEST: the budget template takes three ways to plan an expense
-- category: a share of expected income (plan_pct), a fixed amount
-- (plan_amount), or the month's recurring expenses in it (plan_recurring).
-- template_lines shows each category's amount and its share of expected
-- income, and plan_from_template fills the month from it. Sums stay in SQL.
begin;
select plan(10);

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

-- name|way|amount|pct|recurring|unconverted per category, by name
create function pg_temp.lines(p_book uuid, p_month date) returns text language sql as $$
  select string_agg(c.name || '|' || coalesce(l.way, '-') || '|' || coalesce(l.amount::text, '-') || '|'
                    || coalesce(l.pct::text, '-') || '|' || l.recurring::text || '|' || l.unconverted, '; ' order by c.name)
  from public.template_lines(p_book, p_month) l
  join public.categories c on c.id = l.category_id
$$;

create function pg_temp.planned(p_book uuid, p_category uuid) returns text language sql as $$
  select coalesce(bl.planned_amount::text, '-') from public.budgets b
  left join public.budget_lines bl on bl.budget_id = b.id and bl.category_id = p_category
  where b.book_id = p_book and b.month = '2026-12-01'
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';

select pg_temp.act_as(:'a', 'aal2');
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Needs', 'needs', 50) returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Salary', 'income') returning id as salary \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Car', 'expense') returning id as car \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Food', 'expense') returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Phone', 'expense') returning id as phone \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Rent', 'expense') returning id as rent \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Trips', 'expense') returning id as trips \gset
insert into public.categories (book_id, bucket_id, name, kind, archived_at, plan_amount)
  values (:'book', :'needs', 'Old', 'expense', now(), 5);
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Colones', 'CRC', 'checking') returning id as crc \gset
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Dollars', 'USD', 'savings') returning id as usd \gset
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Euros', 'EUR', 'savings') returning id as eur \gset
insert into public.fx_rates (book_id, currency, quote, valid_from) values (:'book', 'CRC', 500, '2026-12-01');

insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on) values
  (:'book', 'Salary',   'income',  1000,   'USD', :'usd', :'salary', 'months', '2026-01-01'),
  (:'book', 'Car loan', 'expense', 250000, 'CRC', :'crc', :'car',    'months', '2026-01-01'),
  (:'book', 'Phone',    'expense', 20,     'USD', :'usd', :'phone',  'months', '2026-01-10'),
  (:'book', 'Hotel',    'expense', 50,     'EUR', :'eur', :'trips',  'months', '2026-01-20'); -- no EUR rate

-- ---------------------------------------------------------------------------
-- 1. One way per category, expense categories only
-- ---------------------------------------------------------------------------
select throws_ok(format($$ update public.categories set plan_amount = 10 where id = %L $$, :'salary'),
  '23514', null, 'only expense categories take a fixed amount');
select throws_ok(format($$ update public.categories set plan_amount = -1 where id = %L $$, :'rent'),
  '23514', null, 'a fixed amount is not negative');
select throws_ok(format($$ update public.categories set plan_amount = 10, plan_pct = 10 where id = %L $$, :'rent'),
  '23514', null, 'a category is planned one way: not an amount and a share');
select throws_ok(format($$ update public.categories set plan_recurring = true, plan_pct = 10 where id = %L $$, :'rent'),
  '23514', null, 'a category is planned one way: not recurring and a share');

update public.categories set plan_recurring = true where id in (:'car', :'trips');
update public.categories set plan_pct = 10 where id = :'food';
update public.categories set plan_amount = 400 where id = :'rent';

-- ---------------------------------------------------------------------------
-- 2. template_lines: the amount and the share of expected income per category
-- ---------------------------------------------------------------------------
select is(pg_temp.lines(:'book', '2026-12-17'),
  'Car|recurring|500.00|50.00|500.00|0; Food|share|100.00|10.00|0.00|0; Phone|-|-|-|20.00|0; '
  || 'Rent|fixed|400.00|40.00|0.00|0; Trips|recurring|0.00|0.00|0.00|1',
  'recurring expenses convert at the closest rate, a share is of expected income, a fixed amount shows its share; '
  || 'categories outside the template still show their recurring total, and a date with no rate is counted apart');

select is((select distinct total::text || ' ' || total_pct::text from public.template_lines(:'book', '2026-12-01')),
  '1000.00 100.00', 'every row carries the template total and its share of expected income');

-- ---------------------------------------------------------------------------
-- 3. Filling the month
-- ---------------------------------------------------------------------------
select public.plan_from_template(:'book', '2026-12-01');
select is(pg_temp.planned(:'book', :'car') || ' ' || pg_temp.planned(:'book', :'food') || ' '
          || pg_temp.planned(:'book', :'rent') || ' ' || pg_temp.planned(:'book', :'phone'),
  '500.00 100.00 400.00 -', 'each template category gets its amount; others are left out');

select id as phone_item from public.recurring_items where book_id = :'book' and name = 'Phone' \gset
insert into public.recurring_skips (book_id, item_id, due_on) values (:'book', :'phone_item', '2026-12-10');
select is((select recurring::text from public.template_lines(:'book', '2026-12-01') where category_id = :'phone'),
  '0.00', 'a skipped date is not planned');

select is((select coalesce(pct::text, '-') || ' ' || amount::text from public.template_lines(:'book', '2025-06-01')
           where category_id = :'rent'),
  '- 400.00', 'with nothing expected a fixed amount stays and its share is null, not a division by zero');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.template_lines(:'book', '2026-12-01')), 0,
  'another owner sees nothing of this book');

select * from finish();
rollback;
