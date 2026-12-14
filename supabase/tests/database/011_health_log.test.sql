-- BEHAVIORAL TEST: Health Log. Weekly exercise minutes (SPEC §9 #10), count and
-- yes/no habits completed per day in the owner's time zone (#11), the 30-day
-- completion rate, validation and owner isolation.
begin;
select plan(21);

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
update public.profiles set timezone = 'America/Costa_Rica' where owner_id = :'a';
select (now() at time zone 'America/Costa_Rica')::date as today \gset

-- ---------- exercise (SPEC #10) ----------
insert into public.exercise_entries (owner_id, done_on, kind, minutes, intensity) values
  (:'a', '2026-12-12', 'Running', 30, 'moderate'),  -- Saturday: week of Sun 6 Dec
  (:'a', '2026-12-13', 'Walking', 45, null),        -- Sunday: starts the week of 13 Dec
  (:'a', '2026-12-19', 'Cycling', 20, 'vigorous');  -- Saturday: same week
select pg_temp.act_as(:'a', 'aal2');
select is((select string_agg(week_start || '=' || minutes, ',' order by week_start) from public.exercise_weeks),
  '2026-12-06=30,2026-12-13=65', 'SPEC #10: minutes are summed into Sunday-first weeks');
reset role;
select throws_ok(format($$ insert into public.exercise_entries (owner_id, done_on, kind, minutes) values (%L, current_date, 'Run', 0) $$, :'a'),
  '23514', null, 'minutes must be at least 1');
select throws_ok(format($$ insert into public.exercise_entries (owner_id, done_on, kind, minutes, intensity) values (%L, current_date, 'Run', 10, 'extreme') $$, :'a'),
  '23514', null, 'intensity is light, moderate or vigorous');
select throws_ok(format($$ insert into public.exercise_entries (owner_id, done_on, kind, minutes) values (%L, current_date, '', 10) $$, :'a'),
  '23514', null, 'an exercise needs a type');

-- ---------- habits ----------
insert into public.habits (owner_id, name, kind, goal) values (:'a', 'Water', 'count', 8) returning id as water \gset
insert into public.habits (owner_id, name, kind) values (:'a', 'Read scriptures', 'check') returning id as read \gset
select is((select goal from public.habits where id = :'read'), 1, 'a yes/no habit has a goal of 1');
select throws_ok(format($$ insert into public.habits (owner_id, name, kind, goal) values (%L, 'Stretch', 'check', 3) $$, :'a'),
  '23514', null, 'a yes/no habit cannot have a goal above 1');
select throws_ok(format($$ insert into public.habits (owner_id, name, kind, goal) values (%L, 'Steps', 'count', 0) $$, :'a'),
  '23514', null, 'a count habit needs a goal of at least 1');
select throws_ok(format($$ insert into public.habits (owner_id, name, kind) values (%L, 'Water', 'check') $$, :'a'),
  '23505', null, 'habit names are unique per owner');

-- ---------- today (SPEC #11) ----------
insert into public.habit_checkins (owner_id, habit_id, day, count) values (:'a', :'water', :'today', 7);
select pg_temp.act_as(:'a', 'aal2');
select is((select count || '/' || goal || ' ' || complete from public.habit_today where habit_id = :'water'), '7/8 false',
  '7 of 8 glasses is not complete yet');
select is((select count || ' ' || complete from public.habit_today where habit_id = :'read'), '0 false',
  'a habit with no check-in today shows 0, pending');
reset role;
update public.habit_checkins set count = 8 where habit_id = :'water' and day = :'today';
select pg_temp.act_as(:'a', 'aal2');
select ok((select complete from public.habit_today where habit_id = :'water'), 'SPEC #11: 8 of 8 is complete for today');
select ok((select complete from public.habit_days where habit_id = :'water' and day = :'today'), 'SPEC #11: and the calendar day shows it complete');
select is((select today from public.habit_today limit 1), :'today'::date, 'today is the date in the owner''s time zone');
reset role;
select throws_ok(format($$ insert into public.habit_checkins (owner_id, habit_id, day, count) values (%L, %L, %L, 1) $$, :'a', :'water', :'today'),
  '23505', null, 'one check-in row per habit and day (the app updates its count)');

-- ---------- completion rate ----------
-- Water exists for 10 days (today included) and is complete on 5 of them.
update public.habits set created_at = now() - interval '9 days' where id = :'water';
insert into public.habit_checkins (owner_id, habit_id, day, count)
  select :'a', :'water', :'today'::date - n, case when n <= 4 then 8 else 3 end from generate_series(1, 6) n;
select pg_temp.act_as(:'a', 'aal2');
select is((select days_tracked || ' ' || days_complete || ' ' || rate from public.habit_stats where habit_id = :'water'),
  '10 5 50.00', 'completion rate: 5 complete days of the 10 since the habit started');
reset role;
update public.habits set created_at = now() - interval '90 days' where id = :'water';
select pg_temp.act_as(:'a', 'aal2');
select is((select days_tracked from public.habit_stats where habit_id = :'water'), 30, 'the rate looks back 30 days at most');
reset role;

update public.habits set archived_at = now() where id = :'read';
select pg_temp.act_as(:'a', 'aal2');
select is((select count(*)::int from public.habit_today), 1, 'archived habits leave today''s list');
reset role;

-- ---------- isolation ----------
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.exercise_entries) + (select count(*)::int from public.habits)
  + (select count(*)::int from public.habit_checkins) + (select count(*)::int from public.habit_today)
  + (select count(*)::int from public.exercise_weeks), 0, 'B sees none of A''s exercise, habits or check-ins');
select throws_ok(format($$ insert into public.habit_checkins (owner_id, habit_id, day, count) values (%L, %L, current_date, 1) $$, :'b', :'water'),
  '23503', null, 'B cannot check in on A''s habit (composite FK)');
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.habits) + (select count(*)::int from public.habit_stats), 0, 'an aal1 session sees no habits');
reset role;
select ok(not has_table_privilege('anon', 'public.habit_today', 'select')
  and not has_table_privilege('anon', 'public.exercise_weeks', 'select'), 'anon cannot read the Health Log views');

select * from finish();
rollback;
