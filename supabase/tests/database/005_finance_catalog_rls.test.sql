-- BEHAVIORAL RLS TEST: finance catalog (accounts, buckets, categories, fx_rates)
-- Every table is book-secured (private.secure_book_table), so access follows
-- the book. Children use composite FKs (x_id, book_id) because foreign keys
-- bypass RLS: a category can never point at another book's bucket.
begin;
select plan(43);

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

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select id as a_book from public.books where owner_id = :'a' \gset
select id as b_book from public.books where owner_id = :'b' \gset

-- ---------- seed one row per table per book (as postgres) ----------
create temp table books_under_test (who text, book uuid, owner uuid);
insert into books_under_test values ('a', :'a_book', :'a'), ('b', :'b_book', :'b');

insert into public.accounts (book_id, name, currency, kind, created_by)
select book, who || '-checking', 'USD', 'checking', owner from books_under_test;
insert into public.buckets (book_id, name, kind, target_pct, created_by)
select book, who || '-needs', 'needs', 50, owner from books_under_test;
insert into public.categories (book_id, bucket_id, name, kind, created_by)
select t.book, bk.id, t.who || '-groceries', 'expense', t.owner
from books_under_test t join public.buckets bk on bk.book_id = t.book;
insert into public.fx_rates (book_id, currency, rate_to_base, valid_from, created_by)
select book, 'CRC', 0.002, date '2026-12-01', owner from books_under_test;

select id as a_bucket from public.buckets where book_id = :'a_book' \gset
select id as b_bucket from public.buckets where book_id = :'b_book' \gset

create temp table catalog_tables (t text);
insert into catalog_tables values ('accounts'), ('buckets'), ('categories'), ('fx_rates');
grant select on catalog_tables to authenticated;

-- ---------- shape: book-secured, audit column, updated_at trigger ----------
select policies_are('public', t, array[t || '_require_aal2', t || '_book_access'],
  t || ': exactly the aal2 gate and the book access policy')
from catalog_tables order by t;
select has_trigger('public', t, t || '_set_updated_at', t || ': has the updated_at trigger')
from catalog_tables order by t;
select col_default_is('public', t, 'created_by', 'auth.uid()', t || ': created_by defaults to auth.uid()')
from catalog_tables order by t;

-- ---------- composite FK: a category cannot use another book's bucket ----------
select throws_ok(
  format($$ insert into public.categories (book_id, bucket_id, name, kind, created_by)
            values (%L, %L, 'cross-book', 'expense', %L) $$, :'a_book', :'b_bucket', :'a'),
  '23503', null, 'even as postgres, a category cannot point at a bucket in another book');
select throws_ok(
  format($$ update public.categories set bucket_id = %L where book_id = %L $$, :'b_bucket', :'a_book'),
  '23503', null, 'even as postgres, a category cannot be moved onto another book''s bucket');

-- ---------- constraints ----------
select throws_ok(format($$ insert into public.accounts (book_id, name, currency, kind, created_by)
  values (%L, 'bad', 'usd', 'cash', %L) $$, :'a_book', :'a'), '23514', null, 'accounts: currency must be ^[A-Z]{3}$');
select throws_ok(format($$ insert into public.accounts (book_id, name, currency, kind, created_by)
  values (%L, 'bad', 'USD', 'brokerage', %L) $$, :'a_book', :'a'), '23514', null, 'accounts: kind is restricted');
select throws_ok(format($$ insert into public.buckets (book_id, name, kind, target_pct, created_by)
  values (%L, 'bad', 'wants', 100.01, %L) $$, :'a_book', :'a'), '23514', null, 'buckets: target_pct is at most 100');
select throws_ok(format($$ insert into public.buckets (book_id, name, kind, target_pct, created_by)
  values (%L, 'a-needs', 'needs', 10, %L) $$, :'a_book', :'a'), '23505', null, 'buckets: name is unique per book');
select throws_ok(format($$ insert into public.categories (book_id, bucket_id, name, kind, created_by)
  values (%L, %L, 'a-groceries', 'income', %L) $$, :'a_book', :'a_bucket', :'a'), '23505', null, 'categories: name is unique per book');
select throws_ok(format($$ insert into public.fx_rates (book_id, currency, rate_to_base, valid_from, created_by)
  values (%L, 'EUR', 0, current_date, %L) $$, :'a_book', :'a'), '23514', null, 'fx_rates: rate_to_base must be > 0');
select throws_ok(format($$ insert into public.fx_rates (book_id, currency, rate_to_base, valid_from, created_by)
  values (%L, 'CRC', 0.0021, date '2026-12-01', %L) $$, :'a_book', :'a'), '23505', null, 'fx_rates: one rate per currency per day');

-- ---------- as A with MFA (aal2) ----------
select pg_temp.act_as(:'a', 'aal2');

select is(pg_temp.affected(format('select 1 from public.%I where book_id = %L', t, :'b_book')), 0,
  t || ': A cannot see rows in B''s book')
from catalog_tables order by t;
select is(pg_temp.affected(format('update public.%I set updated_at = now() where book_id = %L', t, :'b_book')), 0,
  t || ': A cannot update rows in B''s book')
from catalog_tables order by t;
select is(pg_temp.affected(format('delete from public.%I where book_id = %L', t, :'b_book')), 0,
  t || ': A cannot delete rows in B''s book')
from catalog_tables order by t;

select throws_ok(format($$ insert into public.accounts (book_id, name, currency, kind) values (%L, 'x', 'USD', 'cash') $$, :'b_book'),
  '42501', null, 'accounts: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.buckets (book_id, name, kind) values (%L, 'x', 'wants') $$, :'b_book'),
  '42501', null, 'buckets: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.categories (book_id, bucket_id, name, kind) values (%L, %L, 'x', 'expense') $$, :'b_book', :'b_bucket'),
  '42501', null, 'categories: A cannot insert into B''s book');
select throws_ok(format($$ insert into public.fx_rates (book_id, currency, rate_to_base, valid_from) values (%L, 'EUR', 1.1, current_date) $$, :'b_book'),
  '42501', null, 'fx_rates: A cannot insert into B''s book');

select throws_ok(
  format($$ insert into public.categories (book_id, bucket_id, name, kind) values (%L, %L, 'sneaky', 'expense') $$, :'a_book', :'b_bucket'),
  '23503', null, 'A cannot link their category to B''s bucket by id');
with i as (
  insert into public.accounts (book_id, name, currency, kind)
  values (:'a_book', 'a-cash', 'USD', 'cash') returning created_by
)
select is((select created_by from i), :'a'::uuid, 'created_by is filled from the session user');

-- ---------- as A without MFA (aal1): nothing ----------
select pg_temp.act_as(:'a', 'aal1');
select is(pg_temp.affected(format('select 1 from public.%I', t)), 0, t || ': aal1 session sees no rows')
from catalog_tables order by t;

reset role;
select * from finish();
rollback;
