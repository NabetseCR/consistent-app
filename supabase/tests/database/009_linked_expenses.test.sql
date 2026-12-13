-- BEHAVIORAL TEST: one entry does both. An expense linked to a debt pays it
-- down, and one linked to a goal funds it, while still counting as spending
-- in its budget category. Links are only allowed where they make sense.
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

insert into private.allowed_emails (email) values ('a@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';

insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Savings', 'savings', :'a') returning id as savings \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Income', 'other', :'a') returning id as inc \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Car', 'expense', :'a')
  returning id as car \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'savings', 'Travel', 'expense', :'a')
  returning id as travel \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'inc', 'Salary', 'income', :'a')
  returning id as salary \gset
insert into public.debts (book_id, name, kind, starting_balance, currency, starts_on, installment_amount, created_by)
  values (:'book', 'Car loan', 'loan', 5000000, 'CRC', date '2026-01-01', 200000, :'a') returning id as debt \gset
insert into public.savings_goals (book_id, name, target_amount, target_date, currency, created_by)
  values (:'book', 'Trip', 1000, date '2027-06-01', 'USD', :'a') returning id as goal \gset
-- Same currency as the debt, so only the link rule (not the currency trigger) can reject the pairs below.
insert into public.savings_goals (book_id, name, target_amount, target_date, currency, created_by)
  values (:'book', 'Emergency', 900000, date '2027-06-01', 'CRC', :'a') returning id as crc_goal \gset

-- The car payment: one CRC expense in Car, linked to the loan (rate 0.002 -> $400).
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_rate_to_base, category_id, debt_id, created_by)
  values (:'book', 'expense', date '2026-12-05', 200000, 'CRC', 0.002, :'car', :'debt', :'a');
-- An extra payment logged the old way still counts.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, debt_id, created_by)
  values (:'book', 'debt_payment', date '2026-12-20', 100000, 'CRC', :'debt', :'a');
-- Saving for the trip: a USD expense in Travel, linked to the goal; then a withdrawal.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, goal_id, created_by)
  values (:'book', 'expense', date '2026-12-06', 250, 'USD', :'travel', :'goal', :'a');
insert into public.transactions (book_id, kind, occurred_on, amount, currency, goal_id, created_by)
  values (:'book', 'goal_withdrawal', date '2026-12-07', 50, 'USD', :'goal', :'a');

select pg_temp.act_as(:'a', 'aal2');

select is((select remaining from public.debt_balance where debt_id = :'debt'), 4700000.00,
  'debt: 5,000,000 minus a 200,000 linked expense and a 100,000 payment leaves 4,700,000.00');
select is((select installments_left from public.debt_balance where debt_id = :'debt'), 24,
  'debt: 4,700,000 at 200,000 a month is 24 installments left');
select is((select spent from public.budget_vs_actual where month = '2026-12-01' and category_id = :'car'), 400.00,
  'the same linked expense counts as 400.00 spent in Car (base currency)');
select is((select saved from public.goal_progress where goal_id = :'goal'), 200.00,
  'goal: a 250 linked expense minus a 50 withdrawal is 200.00 saved');
select is((select pct from public.goal_progress where goal_id = :'goal'), 20.00, 'goal: 200 of 1,000 is 20.00%');
select is((select spent from public.budget_vs_actual where month = '2026-12-01' and category_id = :'travel'), 250.00,
  'the goal-linked expense counts as 250.00 spent in Travel');

select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, debt_id)
  values (%L, 'income', current_date, 1, 'CRC', %L, %L) $$, :'book', :'salary', :'debt'), '23514', null,
  'income cannot be linked to a debt');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, debt_id, goal_id)
  values (%L, 'expense', current_date, 1, 'CRC', %L, %L, %L) $$, :'book', :'car', :'debt', :'crc_goal'), '23514', null,
  'one entry cannot pay a debt and fund a goal at once');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, debt_id, goal_id)
  values (%L, 'debt_payment', current_date, 1, 'CRC', %L, %L) $$, :'book', :'debt', :'crc_goal'), '23514', null,
  'a debt payment cannot also be linked to a goal');
select throws_ok(format($$ insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, debt_id)
  values (%L, 'expense', current_date, 1, 'USD', %L, %L) $$, :'book', :'car', :'debt'), '23514', null,
  'a linked expense must be in the debt''s currency');

reset role;
select * from finish();
rollback;
