-- SIGNUP GATE (decision D1)
-- A BEFORE INSERT trigger on auth.users blocks any email that is not on the
-- allowlist. It fires for every way a user can be created (Google OAuth,
-- admin API, direct insert), on every Supabase plan.
begin;
select plan(8);

insert into private.allowed_emails (email) values ('owner@test.local');

create function pg_temp.insert_user(p_email text) returns void language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '{}', '{}', now(), now());
end $$;

select lives_ok($$ select pg_temp.insert_user('owner@test.local') $$,
  'an allowlisted email can be created');

select throws_ok($$ select pg_temp.insert_user('stranger@gmail.com') $$,
  'P0001', 'signup not allowed', 'an email NOT on the allowlist is rejected');

select is((select count(*)::int from auth.users where email = 'stranger@gmail.com'), 0,
  'the rejected user row was never created');

insert into private.allowed_emails (email) values ('family@test.local');
select lives_ok($$ select pg_temp.insert_user('FAMILY@Test.Local') $$,
  'matching is case-insensitive (Google may return mixed case)');

select throws_ok($$ select pg_temp.insert_user(null) $$,
  'P0001', 'signup not allowed', 'a user with no email (e.g. phone/anonymous) is rejected');

select throws_ok($$ insert into private.allowed_emails (email) values ('Mixed@Case.com') $$,
  '23514', null, 'allowlist only stores lower-case emails (no duplicates by case)');

select ok(
  not has_function_privilege('authenticated', 'private.enforce_signup_allowlist()', 'execute')
  and not has_function_privilege('anon', 'private.enforce_signup_allowlist()', 'execute'),
  'API roles cannot call the gate function directly');

select ok(
  not has_table_privilege('authenticated', 'private.allowed_emails', 'insert')
  and not has_table_privilege('anon', 'private.allowed_emails', 'insert'),
  'API roles cannot add themselves to the allowlist');

select * from finish();
rollback;
