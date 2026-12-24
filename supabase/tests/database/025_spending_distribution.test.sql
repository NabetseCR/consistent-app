-- BEHAVIORAL TEST: over the six complete months before this one,
--   bucket_distribution gives each bucket's spending as a share of income next
--   to its target, and top_categories gives the categories that took the most,
--   as a share of all spending. Every sum and share is computed in SQL.
begin;
select plan(6);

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

-- name spent pct/target, in bucket order, then income
create function pg_temp.buckets(p_book uuid) returns text language sql as $$
  select string_agg(b.name || ' ' || b.spent || ' ' || coalesce(b.spent_pct::text, '-') || '/' || b.target_pct, '; ')
         || ' of ' || max(b.income)
  from public.bucket_distribution(p_book) b
$$;

-- rank name (bucket) spent share%, then total spending
create function pg_temp.top(p_book uuid, p_limit int) returns text language sql as $$
  select string_agg(t.rank || ' ' || t.name || ' (' || t.bucket || ') ' || t.spent || ' ' || t.share_pct || '%', '; ' order by t.rank)
         || ' of ' || max(t.total_spent)
  from public.top_categories(p_book, p_limit) t
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';
select date_trunc('month', current_date)::date as m0 \gset

select pg_temp.act_as(:'a', 'aal2');
insert into public.buckets (book_id, name, kind, target_pct, sort_order) values
  (:'book', 'Needs',   'needs',   50, 1),
  (:'book', 'Wants',   'wants',   30, 2),
  (:'book', 'Savings', 'savings', 20, 3);
insert into public.buckets (book_id, name, kind, target_pct, sort_order) values (:'book', 'Income', 'other', 0, 4)
  returning id as inc \gset
select id as needs from public.buckets where book_id = :'book' and name = 'Needs' \gset
select id as wants from public.buckets where book_id = :'book' and name = 'Wants' \gset
insert into public.categories (book_id, bucket_id, name, kind) values
  (:'book', :'needs', 'Rent', 'expense'),
  (:'book', :'needs', 'Food', 'expense'),
  (:'book', :'wants', 'Fun',  'expense'),
  (:'book', :'wants', 'Unused', 'expense'),
  (:'book', :'inc',   'Salary', 'income');
select id as rent from public.categories where book_id = :'book' and name = 'Rent' \gset
select id as food from public.categories where book_id = :'book' and name = 'Food' \gset
select id as fun from public.categories where book_id = :'book' and name = 'Fun' \gset
select id as salary from public.categories where book_id = :'book' and name = 'Salary' \gset

select is(pg_temp.buckets(:'book'), 'Needs 0.00 -/50.00; Wants 0.00 -/30.00; Savings 0.00 -/20.00; Income 0.00 -/0.00 of 0.00',
  'with no income yet every bucket shows its target and no share');

-- Each of the six months before: 1000 in, rent 400, food 150, fun 50.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id)
select :'book', k.kind, (:'m0'::date - make_interval(months => n))::date + 3, k.amount, 'USD', k.category_id
from generate_series(1, 6) n
cross join (values ('income', 1000, :'salary'::uuid), ('expense', 400, :'rent'::uuid),
                   ('expense', 150, :'food'::uuid), ('expense', 50, :'fun'::uuid)) k(kind, amount, category_id);
-- This month and seven months ago are outside the window.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id) values
  (:'book', 'expense', :'m0', 5000, 'USD', :'fun'),
  (:'book', 'expense', (:'m0'::date - interval '7 months')::date + 3, 5000, 'USD', :'fun');

select is(pg_temp.buckets(:'book'),
  'Needs 3300.00 55.0/50.00; Wants 300.00 5.0/30.00; Savings 0.00 0.0/20.00; Income 0.00 0.0/0.00 of 6000.00',
  'each bucket''s spending over the six complete months, as a share of their income, next to its target');

select is(pg_temp.top(:'book', 5),
  '1 Rent (Needs) 2400.00 66.7%; 2 Food (Needs) 900.00 25.0%; 3 Fun (Wants) 300.00 8.3% of 3600.00',
  'categories by spending, as a share of all spending; one with nothing spent is left out');

select is(pg_temp.top(:'book', 2), '1 Rent (Needs) 2400.00 66.7%; 2 Food (Needs) 900.00 25.0% of 3600.00',
  'the limit keeps only the top ones, still shared of all spending');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.bucket_distribution(:'book')) + (select count(*)::int from public.top_categories(:'book', 5)), 0,
  'another owner sees nothing of this book');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.bucket_distribution(:'book')) + (select count(*)::int from public.top_categories(:'book', 5)), 0,
  'without the second factor nothing is visible');

select * from finish();
rollback;
