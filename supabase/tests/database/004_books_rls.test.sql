-- BEHAVIORAL RLS TEST: books and the book-owned table pattern (Finances F1)
-- A "book" owns finance data. v1: one personal book per user, created at
-- signup. Every finance table is secured with private.secure_book_table(),
-- so access follows the book, never the row's creator.
begin;
select plan(22);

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

-- ---------- signup creates exactly one personal book ----------
select is((select count(*)::int from public.books where owner_id = :'a'), 1,
  'signup created one book for the new user');
select is((select kind || ':' || base_currency from public.books where owner_id = :'a'), 'personal:USD',
  'the book is personal and takes the profile home currency (USD)');
select throws_ok(
  format($$ insert into public.books (owner_id, kind, name) values (%L, 'personal', 'Second') $$, :'a'),
  '23505', null, 'a user cannot have two personal books');

-- ---------- a scratch book-owned table secured by the helper ----------
create table public.zz_book_probe (
  id      uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books (id) on delete cascade,
  note    text
);
select private.secure_book_table('public.zz_book_probe');
insert into public.zz_book_probe (book_id, note) values (:'a_book', 'a-row'), (:'b_book', 'b-row');

select policies_are('public', 'zz_book_probe',
  array['zz_book_probe_require_aal2', 'zz_book_probe_book_access'],
  'secure_book_table adds exactly the aal2 gate and the book access policy');
select has_index('public', 'zz_book_probe', 'zz_book_probe_book_id_idx',
  'secure_book_table indexes book_id');

-- ---------- as A with MFA (aal2) ----------
select pg_temp.act_as(:'a', 'aal2');

select is((select count(*)::int from public.books), 1, 'A sees only their own book');
select is((select array_agg(note) from public.zz_book_probe), array['a-row'],
  'A sees only rows in their own book');
select ok(private.can_access_book(:'a_book'), 'can_access_book: true for my book');
select ok(not private.can_access_book(:'b_book'), 'can_access_book: false for another user''s book');
select ok(not private.can_access_book(null), 'can_access_book: false for null');

select lives_ok(format($$ insert into public.zz_book_probe (book_id, note) values (%L, 'a-2') $$, :'a_book'),
  'A can insert into their own book');
select throws_ok(format($$ insert into public.zz_book_probe (book_id, note) values (%L, 'x') $$, :'b_book'),
  '42501', null, 'A cannot insert a row into B''s book');
select is(pg_temp.affected(format($$ update public.zz_book_probe set note = 'hacked' where book_id = %L $$, :'b_book')), 0,
  'A cannot update rows in B''s book');
select is(pg_temp.affected(format($$ delete from public.zz_book_probe where book_id = %L $$, :'b_book')), 0,
  'A cannot delete rows in B''s book');
select throws_ok(format($$ update public.zz_book_probe set book_id = %L where note = 'a-row' $$, :'b_book'),
  '42501', null, 'A cannot move their row into B''s book');
select throws_ok(format($$ insert into public.books (owner_id, kind, name) values (%L, 'household', 'Fake') $$, :'b'),
  '42501', null, 'A cannot create a book owned by B');
select is(pg_temp.affected(format($$ update public.books set name = 'hacked' where id = %L $$, :'b_book')), 0,
  'A cannot rename B''s book');

-- ---------- as A without MFA (aal1): nothing ----------
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.books), 0, 'aal1 session sees no books');
select is((select count(*)::int from public.zz_book_probe), 0, 'aal1 session sees no book rows');
select throws_ok(format($$ insert into public.zz_book_probe (book_id, note) values (%L, 'x') $$, :'a_book'),
  '42501', null, 'aal1 session cannot insert even into its own book');

reset role;

-- ---------- the helpers are not API-callable ----------
select ok(
  not has_function_privilege('authenticated', 'private.secure_book_table(regclass)', 'execute')
  and not has_function_privilege('anon', 'private.secure_book_table(regclass)', 'execute'),
  'API roles cannot call secure_book_table');
select ok(not has_function_privilege('anon', 'private.can_access_book(uuid)', 'execute'),
  'anon cannot call can_access_book');

select * from finish();
rollback;
