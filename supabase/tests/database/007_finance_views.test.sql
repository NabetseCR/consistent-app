-- BEHAVIORAL TEST: finance views (budget_vs_actual, month_summary,
-- goal_progress, debt_balance). All are security_invoker, so they return
-- only what the caller's RLS allows. Fixtures follow SPEC §9 #5 and #6.
begin;
select plan(19);

-- ---------- helpers (pg_temp: vanish with the transaction) ----------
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

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset

-- ---------- A's fixtures (as postgres, so created_by is explicit) ----------
update public.books set base_currency = 'CRC' where id = :'book';

insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a')
  returning id as bucket \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'bucket', 'Food', 'expense', :'a')
  returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'bucket', 'Fun', 'expense', :'a')
  returning id as fun \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'bucket', 'Salary', 'income', :'a')
  returning id as salary \gset
insert into public.budgets (book_id, month, created_by) values (:'book', date '2026-12-01', :'a')
  returning id as budget \gset
insert into public.budget_lines (book_id, budget_id, category_id, planned_amount, created_by)
  values (:'book', :'budget', :'food', 100000, :'a');
insert into public.fx_rates (book_id, currency, rate_to_base, valid_from, created_by)
  values (:'book', 'USD', 500, date '2026-12-01', :'a');

-- SPEC #5: 30,000 CRC + 50 USD at 500 = 55,000 spent of a 100,000 Food budget.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_rate_to_base, category_id, created_by) values
  (:'book', 'expense', date '2026-12-03', 30000, 'CRC', 1,   :'food',   :'a'),
  (:'book', 'expense', date '2026-12-10', 50,    'USD', 500, :'food',   :'a'),
  (:'book', 'expense', date '2026-12-11', 1000,  'CRC', 1,   :'fun',    :'a'),
  (:'book', 'income',  date '2026-12-01', 200000,'CRC', 1,   :'salary', :'a'),
  (:'book', 'expense', date '2026-11-30', 999,   'CRC', 1,   :'food',   :'a'); -- previous month: must not count

-- SPEC #6: goal of 1,000 with 300 in and 50 out = 250 saved (25%).
insert into public.savings_goals (book_id, name, target_amount, target_date, currency, created_by)
  values (:'book', 'Trip', 1000, (date_trunc('month', current_date) + interval '5 months')::date, 'CRC', :'a')
  returning id as goal \gset
insert into public.savings_goals (book_id, name, target_amount, target_date, currency, created_by)
  values (:'book', 'Done', 100, current_date, 'CRC', :'a')
  returning id as done_goal \gset
insert into public.transactions (book_id, kind, occurred_on, amount, currency, goal_id, created_by) values
  (:'book', 'goal_contribution', date '2026-12-02', 300, 'CRC', :'goal',      :'a'),
  (:'book', 'goal_withdrawal',   date '2026-12-04', 50,  'CRC', :'goal',      :'a'),
  (:'book', 'goal_contribution', date '2026-12-02', 100, 'CRC', :'done_goal', :'a');

-- SPEC #6: debt of 5,000 with one 500 payment = 4,500 remaining.
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, installment_amount, created_by)
  values (:'book', 'Car', 'loan', 5000, 'CRC', date '2026-01-01', 500, :'a')
  returning id as debt \gset
insert into public.transactions (book_id, kind, occurred_on, amount, currency, debt_id, created_by)
  values (:'book', 'debt_payment', date '2026-12-15', 500, 'CRC', :'debt', :'a');

create temp table finance_views (v text);
insert into finance_views values ('budget_vs_actual'), ('debt_balance'), ('goal_progress'), ('month_summary');
grant select on finance_views to authenticated;

create function pg_temp.row_count(q text) returns int language plpgsql as $$
declare n int;
begin
  execute format('select count(*) from (%s) q', q) into n;
  return n;
end $$;

-- ---------- as A with MFA (aal2): the numbers ----------
select pg_temp.act_as(:'a', 'aal2');

select is((select spent from public.budget_vs_actual where month = '2026-12-01' and category_id = :'food'),
  55000.00, 'SPEC #5: Food spent is 55,000.00 (30,000 CRC + 50 USD at 500)');
select is((select remaining from public.budget_vs_actual where month = '2026-12-01' and category_id = :'food'),
  45000.00, 'SPEC #5: Food remaining is 45,000.00');
select is((select planned || '/' || spent || '/' || remaining from public.budget_vs_actual
           where month = '2026-12-01' and category_id = :'fun'),
  '0/1000.00/-1000.00', 'a category with spending but no budget line shows planned 0');

select is((select income || '/' || planned_total || '/' || spent_total || '/' || unallocated
           from public.month_summary where book_id = :'book' and month = '2026-12-01'),
  '200000.00/100000.00/56000.00/100000.00', 'month_summary: income, planned, spent and unallocated for the month');

select is((select pct from public.goal_progress where goal_id = :'goal'), 25.00,
  'SPEC #6: 300 in, 50 out of a 1,000 goal is 25.00%');
select is((select remaining from public.goal_progress where goal_id = :'goal'), 750.00,
  'goal_progress: remaining is 750.00');
select is((select monthly_needed from public.goal_progress where goal_id = :'goal'), 150.00,
  'goal_progress: 750 over 5 months left is 150.00 a month');
select ok((select monthly_needed is null and pct = 100 and remaining = 0 from public.goal_progress where goal_id = :'done_goal'),
  'goal_progress: a reached goal needs nothing more (monthly_needed null)');

select is((select remaining from public.debt_balance where debt_id = :'debt'), 4500.00,
  'SPEC #6: a 5,000 debt with one 500 payment has 4,500.00 remaining');
select is((select installments_left from public.debt_balance where debt_id = :'debt'), 9,
  'debt_balance: 4,500 at 500 a month is 9 installments left');

update public.fx_rates set rate_to_base = 600 where book_id = :'book' and currency = 'USD';
select is((select spent from public.budget_vs_actual where month = '2026-12-01' and category_id = :'food'),
  55000.00, 'changing an fx_rates row does not change past totals');

-- ---------- as B with MFA: none of A's data ----------
select pg_temp.act_as(:'b', 'aal2');
select is(pg_temp.row_count(format('select 1 from public.%I where book_id = %L', v, :'book')), 0,
  v || ': B sees nothing of A''s book')
from finance_views order by v;

-- ---------- as A without MFA (aal1): nothing ----------
select pg_temp.act_as(:'a', 'aal1');
select is(pg_temp.row_count(format('select 1 from public.%I', v)), 0, v || ': aal1 session sees no rows')
from finance_views order by v;

reset role;
select * from finish();
rollback;
