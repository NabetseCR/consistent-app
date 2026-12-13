-- BEHAVIORAL TEST: bucket_vs_target. Each bucket's planned and spent totals
-- as a share of the month's income, next to its target_pct (the 50/30/20 check).
-- security_invoker, so the tables' RLS decides what the caller sees.
begin;
select plan(9);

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

-- Needs 50%: Food 100,000 + Bills 26,000 planned of 200,000 income = 63.0%.
insert into public.buckets (book_id, name, kind, target_pct, created_by) values (:'book', 'Needs', 'needs', 50, :'a')
  returning id as needs \gset
insert into public.buckets (book_id, name, kind, target_pct, created_by) values (:'book', 'Wants', 'wants', 30, :'a')
  returning id as wants \gset
insert into public.buckets (book_id, name, kind, target_pct, created_by) values (:'book', 'Income', 'other', 0, :'a')
  returning id as inc \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Food', 'expense', :'a')
  returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Bills', 'expense', :'a')
  returning id as bills \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'wants', 'Fun', 'expense', :'a')
  returning id as fun \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'inc', 'Salary', 'income', :'a')
  returning id as salary \gset

insert into public.budgets (book_id, month, created_by) values (:'book', date '2026-12-01', :'a') returning id as dec \gset
insert into public.budget_lines (book_id, budget_id, category_id, planned_amount, created_by) values
  (:'book', :'dec', :'food', 100000, :'a'),
  (:'book', :'dec', :'bills', 26000, :'a');
insert into public.budgets (book_id, month, created_by) values (:'book', date '2026-11-01', :'a') returning id as nov \gset
insert into public.budget_lines (book_id, budget_id, category_id, planned_amount, created_by)
  values (:'book', :'nov', :'food', 90000, :'a');

insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_rate_to_base, category_id, created_by) values
  (:'book', 'income',  date '2026-12-01', 200000, 'CRC', 1, :'salary', :'a'),
  (:'book', 'expense', date '2026-12-03', 30000,  'CRC', 1, :'food',   :'a'),
  (:'book', 'expense', date '2026-12-05', 1000,   'CRC', 1, :'fun',    :'a');

select pg_temp.act_as(:'a', 'aal2');

select is((select planned || '/' || spent || '/' || planned_pct || '/' || spent_pct || '/' || target_pct
           from public.bucket_vs_target where month = '2026-12-01' and bucket_id = :'needs'),
  '126000.00/30000.00/63.0/15.0/50.00', 'Needs: 126,000 planned and 30,000 spent of 200,000 income, target 50%');
select is((select planned || '/' || spent || '/' || planned_pct || '/' || spent_pct
           from public.bucket_vs_target where month = '2026-12-01' and bucket_id = :'wants'),
  '0/1000.00/0.0/0.5', 'Wants: no plan, 1,000 spent is 0.5% of income');
select is((select income from public.bucket_vs_target where month = '2026-12-01' and bucket_id = :'needs'),
  200000.00, 'the month''s income is carried on every bucket row');
select is((select count(*)::int from public.bucket_vs_target where month = '2026-12-01'), 3,
  'every bucket of the book has a row for the month, even with nothing in it');
select ok((select planned = 90000 and planned_pct is null and spent_pct is null
           from public.bucket_vs_target where month = '2026-11-01' and bucket_id = :'needs'),
  'a month with no income has totals but no percentages (no division by zero)');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.bucket_vs_target where book_id = :'book'), 0, 'B sees nothing of A''s book');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.bucket_vs_target), 0, 'an aal1 session sees no rows');

reset role;
select ok(not has_table_privilege('anon', 'public.bucket_vs_target', 'select'), 'anon cannot read bucket_vs_target');
select ok(not has_table_privilege('authenticated', 'public.bucket_vs_target', 'insert'), 'bucket_vs_target is read-only');

select * from finish();
rollback;
