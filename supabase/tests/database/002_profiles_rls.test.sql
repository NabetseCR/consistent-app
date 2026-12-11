-- BEHAVIORAL RLS TEST: profiles
-- Acts as real users (via JWT claims, exactly as PostgREST does) and tries to
-- read and change data it must not reach. Copy this file's pattern for every
-- new table in later steps.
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

-- Runs a statement as the CURRENT role and returns how many rows it touched.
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

-- ---------- trigger: every user gets exactly one profile ----------
select is((select count(*)::int from public.profiles where owner_id in (:'a', :'b')), 2,
  'signup trigger created one profile per user');

-- ---------- A with MFA (aal2): own row ----------
select pg_temp.act_as(:'a', 'aal2');

select results_eq($$ select owner_id from public.profiles $$, array[:'a'::uuid],
  'A (aal2) sees exactly their own profile, never B''s');

select is(pg_temp.affected(format('update public.profiles set home_currency = ''EUR'' where owner_id = %L', :'a')),
  1, 'A (aal2) can update their own profile');

-- ---------- A with MFA (aal2): B's row ----------
select is(pg_temp.affected(format('update public.profiles set home_currency = ''JPY'' where owner_id = %L', :'b')),
  0, 'A cannot update B''s profile (0 rows)');

select is(pg_temp.affected(format('delete from public.profiles where owner_id = %L', :'b')),
  0, 'A cannot delete B''s profile (0 rows)');

select throws_ok(
  format('insert into public.profiles (owner_id) values (%L)', :'b'),
  '42501', null, 'A cannot insert a row owned by B (WITH CHECK)');

select throws_ok(
  format('update public.profiles set owner_id = %L where owner_id = %L', :'b', :'a'),
  '42501', null, 'A cannot hand their row over to B (WITH CHECK on update)');

select throws_ok(
  format('update public.profiles set owner_id = %L where owner_id = %L', gen_random_uuid(), :'a'),
  '42501', null, 'A cannot re-own their row to an arbitrary id');

-- ---------- A WITHOUT MFA (aal1): nothing at all ----------
select pg_temp.act_as(:'a', 'aal1');

select is_empty($$ select 1 from public.profiles $$, 'A (aal1, MFA skipped) reads zero rows');

select is(pg_temp.affected(format('update public.profiles set home_currency = ''GBP'' where owner_id = %L', :'a')),
  0, 'A (aal1) cannot update even their own profile');

select is(pg_temp.affected(format('delete from public.profiles where owner_id = %L', :'a')),
  0, 'A (aal1) cannot delete even their own profile');

select throws_ok(
  format('insert into public.profiles (owner_id) values (%L)', gen_random_uuid()),
  '42501', null, 'A (aal1) cannot insert');

-- ---------- missing / forged aal claim ----------
reset role;
select set_config('request.jwt.claims', json_build_object('sub', :'a', 'role', 'authenticated')::text, true);
set local role authenticated;
select is_empty($$ select 1 from public.profiles $$, 'a JWT with no aal claim reads zero rows (fail closed)');

reset role;
select set_config('request.jwt.claims', json_build_object('sub', :'a', 'role', 'authenticated', 'aal', 'AAL2')::text, true);
set local role authenticated;
select is_empty($$ select 1 from public.profiles $$, 'aal check is exact: "AAL2" is not "aal2"');

-- ---------- authenticated but no sub ----------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select is_empty($$ select 1 from public.profiles $$, 'aal2 JWT without a subject reads zero rows');

-- ---------- anon: no grants at all ----------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select throws_ok($$ select 1 from public.profiles $$, '42501', null, 'anon is denied outright (no table grant)');
select throws_ok(format('insert into public.profiles (owner_id) values (%L)', :'a'), '42501', null,
  'anon cannot insert');

-- ---------- B sees only B ----------
reset role;
select pg_temp.act_as(:'b', 'aal2');
select results_eq($$ select home_currency from public.profiles $$, array['USD'::text],
  'B sees only their own profile, untouched by A''s attempts');

reset role;
select is((select home_currency::text from public.profiles where owner_id = :'a'), 'EUR',
  'A''s legitimate update persisted');

select * from finish();
rollback;
