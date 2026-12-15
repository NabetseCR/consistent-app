-- BEHAVIORAL TEST: push subscriptions (step 7). One row per device the owner
-- turned reminders on for; owner-only, aal2-only, and only https push endpoints.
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

select pg_temp.act_as(:'a', 'aal2');
select lives_ok($$
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_agent)
  values ('https://web.push.apple.com/QAbc', 'BPk3y', 'au7h', 'iPhone')
$$, 'the owner saves this device''s subscription');
select is((select owner_id from public.push_subscriptions), :'a'::uuid, 'owner_id defaults to the caller');
select throws_ok($$
  insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://web.push.apple.com/QAbc', 'BPk3y', 'au7h')
$$, '23505', null, 'one row per device: the same endpoint twice is a duplicate (the app upserts)');
select throws_ok($$
  insert into public.push_subscriptions (endpoint, p256dh, auth) values ('http://evil.test/push', 'k', 'a')
$$, '23514', null, 'only https push endpoints are stored');

select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.push_subscriptions), 0, 'B sees none of A''s devices');
select is_empty($$ delete from public.push_subscriptions returning 1 $$, 'B cannot delete A''s devices');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.push_subscriptions), 0, 'an aal1 session sees no devices');
reset role;

select ok(not has_table_privilege('anon', 'public.push_subscriptions', 'select'), 'anon cannot read subscriptions');
select ok(has_table_privilege('service_role', 'public.push_subscriptions', 'select,delete'),
  'the sender (service role) reads subscriptions and prunes expired ones');

select * from finish();
rollback;
