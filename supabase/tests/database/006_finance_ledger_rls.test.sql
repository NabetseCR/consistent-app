-- BEHAVIORAL RLS TEST: finance ledger (savings_goals, debts, budgets,
-- budget_lines, transactions). All book-secured. Every link between finance
-- tables is a composite FK (x_id, book_id), because FKs bypass RLS.
begin;
select plan(61);

-- ---------- helpers (pg_temp: vanish with the transaction) ----------
create function pg_temp.create_user(p_email text) returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '{}', '{}', now(), now());
  return uid;
end $$;

create function pg_temp.affected(q text) returns int language plpgsql as $$
declare n int;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

create function pg_temp.act_as(p_uid uuid, p_aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- One full set of rows in a book (as postgres, so created_by is explicit).
create function pg_temp.seed_book(p_book uuid, p_owner uuid) returns void language plpgsql as $$
declare acc uuid; acc2 uuid; bkt uuid; cat uuid; gl uuid; dbt uuid; bud uuid;
begin
  insert into public.accounts (book_id, name, currency, kind, created_by)
    values (p_book, 'Checking', 'CRC', 'checking', p_owner) returning id into acc;
  insert into public.accounts (book_id, name, currency, kind, created_by)
    values (p_book, 'Savings', 'CRC', 'savings', p_owner) returning id into acc2;
  insert into public.buckets (book_id, name, kind, target_pct, created_by)
    values (p_book, 'Needs', 'needs', 50, p_owner) returning id into bkt;
  insert into public.categories (book_id, bucket_id, name, kind, created_by)
    values (p_book, bkt, 'Food', 'expense', p_owner) returning id into cat;
  insert into public.savings_goals (book_id, name, target_amount, target_date, currency, account_id, created_by)
    values (p_book, 'Emergency', 1000, date '2027-12-01', 'CRC', acc2, p_owner) returning id into gl;
  insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, installment_amount, account_id, created_by)
    values (p_book, 'Car', 'loan', 5000, 'CRC', date '2026-01-01', 500, acc, p_owner) returning id into dbt;
  insert into public.budgets (book_id, month, created_by)
    values (p_book, date '2026-12-01', p_owner) returning id into bud;
  insert into public.budget_lines (book_id, budget_id, category_id, planned_amount, created_by)
    values (p_book, bud, cat, 100000, p_owner);
  insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id, created_by)
    values (p_book, 'expense', date '2026-12-05', 30000, 'CRC', cat, acc, p_owner);
end $$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as a_book from public.books where owner_id = :'a' \gset
select id as b_book from public.books where owner_id = :'b' \gset
select pg_temp.seed_book(:'a_book', :'a');
select pg_temp.seed_book(:'b_book', :'b');

select id as a_acc  from public.accounts      where book_id = :'a_book' and name = 'Checking' \gset
select id as a_acc2 from public.accounts      where book_id = :'a_book' and name = 'Savings' \gset
select id as a_cat  from public.categories    where book_id = :'a_book' \gset
select id as a_goal from public.savings_goals where book_id = :'a_book' \gset
select id as a_debt from public.debts         where book_id = :'a_book' \gset
select id as a_bud  from public.budgets       where book_id = :'a_book' \gset
select id as b_acc  from public.accounts      where book_id = :'b_book' and name = 'Checking' \gset
select id as b_cat  from public.categories    where book_id = :'b_book' \gset
select id as b_goal from public.savings_goals where book_id = :'b_book' \gset
select id as b_debt from public.debts         where book_id = :'b_book' \gset
select id as b_bud  from public.budgets       where book_id = :'b_book' \gset

create temp table ledger_tables (t text);
insert into ledger_tables values ('budget_lines'), ('budgets'), ('debts'), ('savings_goals'), ('transactions');
grant select on ledger_tables to authenticated;

-- ---------- shape ----------
select policies_are('public', t, array[t || '_require_aal2', t || '_book_access'],
  t || ': exactly the aal2 gate and the book access policy')
from ledger_tables order by t;
select has_trigger('public', t, t || '_set_updated_at', t || ': has the updated_at trigger')
from ledger_tables order by t;
select has_trigger('public', 'transactions', 'transactions_enforce_currency',
  'transactions: has the goal/debt currency trigger');

-- ---------- composite FKs reject cross-book links, even as postgres ----------
select throws_ok(format($$ insert into public.savings_goals (book_id, name, target_amount, target_date, currency, account_id, created_by)
  values (%L, 'x', 1, current_date, 'CRC', %L, %L) $$, :'a_book', :'b_acc', :'a'), '23503', null, 'savings_goals.account_id: no cross-book link');
select throws_ok(format($$ insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, account_id, created_by)
  values (%L, 'x', 'card', 1, 'CRC', current_date, %L, %L) $$, :'a_book', :'b_acc', :'a'), '23503', null, 'debts.account_id: no cross-book link');
select throws_ok(format($$ insert into public.budget_lines (book_id, budget_id, category_id, planned_amount, created_by)
  values (%L, %L, %L, 1, %L) $$, :'a_book', :'b_bud', :'a_cat', :'a'), '23503', null, 'budget_lines.budget_id: no cross-book link');
select throws_ok(format($$ insert into public.budget_lines (book_id, budget_id, category_id, planned_amount, created_by)
  values (%L, %L, %L, 1, %L) $$, :'a_book', :'a_bud', :'b_cat', :'a'), '23503', null, 'budget_lines.category_id: no cross-book link');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, created_by)
  values (%L, 'expense', current_date, 1, 'CRC', %L, %L) $$, :'a_book', :'b_cat', :'a'), '23503', null, 'transactions.category_id: no cross-book link');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, account_id, created_by)
  values (%L, 'expense', current_date, 1, 'CRC', %L, %L, %L) $$, :'a_book', :'a_cat', :'b_acc', :'a'), '23503', null, 'transactions.account_id: no cross-book link');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, to_account_id, to_amount, created_by)
  values (%L, 'transfer', current_date, 1, 'CRC', %L, %L, 1, %L) $$, :'a_book', :'a_acc', :'b_acc', :'a'), '23503', null, 'transactions.to_account_id: no cross-book link');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, goal_id, created_by)
  values (%L, 'goal_contribution', current_date, 1, 'CRC', %L, %L) $$, :'a_book', :'b_goal', :'a'), '23503', null, 'transactions.goal_id: no cross-book link');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, debt_id, created_by)
  values (%L, 'debt_payment', current_date, 1, 'CRC', %L, %L) $$, :'a_book', :'b_debt', :'a'), '23503', null, 'transactions.debt_id: no cross-book link');

-- ---------- per-kind CHECK rules ----------
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, created_by)
  values (%L, 'income', current_date, 1, 'CRC', %L) $$, :'a_book', :'a'), '23514', null, 'income needs a category');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, created_by)
  values (%L, 'expense', current_date, 1, 'CRC', %L) $$, :'a_book', :'a'), '23514', null, 'expense needs a category');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, created_by)
  values (%L, 'goal_contribution', current_date, 1, 'CRC', %L) $$, :'a_book', :'a'), '23514', null, 'goal_contribution needs a goal');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, created_by)
  values (%L, 'goal_withdrawal', current_date, 1, 'CRC', %L) $$, :'a_book', :'a'), '23514', null, 'goal_withdrawal needs a goal');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, created_by)
  values (%L, 'debt_payment', current_date, 1, 'CRC', %L) $$, :'a_book', :'a'), '23514', null, 'debt_payment needs a debt');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, to_amount, created_by)
  values (%L, 'transfer', current_date, 1, 'CRC', %L, 1, %L) $$, :'a_book', :'a_acc', :'a'), '23514', null, 'transfer needs both accounts');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, to_account_id, to_amount, created_by)
  values (%L, 'transfer', current_date, 1, 'CRC', %L, %L, 1, %L) $$, :'a_book', :'a_acc', :'a_acc', :'a'), '23514', null, 'transfer needs two different accounts');

-- ---------- other constraints ----------
select throws_ok(format($$ insert into public.budgets (book_id, month, created_by) values (%L, date '2027-01-15', %L) $$, :'a_book', :'a'),
  '23514', null, 'budgets: month must be the first day of a month');
select throws_ok(format($$ insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, ends_on, created_by)
  values (%L, 'x', 'installment', 1, 'CRC', date '2026-06-01', date '2026-05-01', %L) $$, :'a_book', :'a'),
  '23514', null, 'debts: ends_on cannot be before starts_on');

with t as (
  insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, created_by)
  values (:'a_book', 'expense', date '2026-12-06', 50, 'USD', 0.002, :'a_cat', :'a') returning amount_base
)
select is((select amount_base from t), 25000.00::numeric(14,2), 'amount_base = round(amount / fx_quote, 2): 50 USD at 1 CRC = 0.002 USD is 25000.00');

-- ---------- goal/debt payments stay in the goal's or debt's currency ----------
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, debt_id, created_by)
  values (%L, 'debt_payment', current_date, 10, 'USD', 0.002, %L, %L) $$, :'a_book', :'a_debt', :'a'),
  '23514', null, 'a USD payment to a CRC debt is rejected');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, goal_id, created_by)
  values (%L, 'goal_contribution', current_date, 10, 'USD', 0.002, %L, %L) $$, :'a_book', :'a_goal', :'a'),
  '23514', null, 'a USD contribution to a CRC goal is rejected');
select lives_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, debt_id, created_by)
  values (%L, 'debt_payment', current_date, 500, 'CRC', %L, %L) $$, :'a_book', :'a_debt', :'a'),
  'a CRC payment to a CRC debt is accepted');

-- ---------- deleting a budget removes its lines ----------
select is(pg_temp.affected(format($$ delete from public.budgets where id = %L $$, :'b_bud')), 1,
  'a budget can be deleted while it has lines');
select is((select count(*)::int from public.budget_lines where budget_id = :'b_bud'), 0,
  'deleting a budget cascades to its budget_lines');
-- put B's budget back for the isolation tests
select pg_temp.affected(format($$ insert into public.budgets (book_id, month, created_by) values (%L, date '2026-12-01', %L) $$, :'b_book', :'b'));

-- ---------- as A with MFA (aal2) ----------
select pg_temp.act_as(:'a', 'aal2');

select is(pg_temp.affected(format('select 1 from public.%I where book_id = %L', t, :'b_book')), 0,
  t || ': A cannot see rows in B''s book')
from ledger_tables order by t;
select is(pg_temp.affected(format('update public.%I set updated_at = now() where book_id = %L', t, :'b_book')), 0,
  t || ': A cannot update rows in B''s book')
from ledger_tables order by t;
select is(pg_temp.affected(format('delete from public.%I where book_id = %L', t, :'b_book')), 0,
  t || ': A cannot delete rows in B''s book')
from ledger_tables order by t;

select throws_ok(format($$ insert into public.savings_goals (book_id, name, target_amount, target_date, currency) values (%L, 'x', 1, current_date, 'CRC') $$, :'b_book'),
  '42501', null, 'savings_goals: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on) values (%L, 'x', 'card', 1, 'CRC', current_date) $$, :'b_book'),
  '42501', null, 'debts: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.budgets (book_id, month) values (%L, date '2027-02-01') $$, :'b_book'),
  '42501', null, 'budgets: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.budget_lines (book_id, budget_id, category_id, planned_amount)
  select %L, id, %L, 1 from public.budgets limit 1 $$, :'b_book', :'b_cat'),
  '42501', null, 'budget_lines: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id) values (%L, 'expense', current_date, 1, 'CRC', %L) $$, :'b_book', :'b_cat'),
  '42501', null, 'transactions: A cannot insert into B''s book');

select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, goal_id)
  values (%L, 'goal_contribution', current_date, 1, 'CRC', %L) $$, :'a_book', :'b_goal'),
  '23503', null, 'A cannot log a contribution to B''s goal by id');

-- ---------- as A without MFA (aal1): nothing ----------
select pg_temp.act_as(:'a', 'aal1');
select is(pg_temp.affected(format('select 1 from public.%I', t)), 0, t || ': aal1 session sees no rows')
from ledger_tables order by t;

reset role;
select * from finish();
rollback;
