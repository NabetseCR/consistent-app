-- BEHAVIORAL TEST: Care. Medication schedules expand into individual doses in
-- the owner's time zone (SPEC §9 unit list; #12 marks a dose taken), appointment
-- reminder lead times (#13), the dental cleaning cycle (#14) and isolation.
begin;
select plan(26);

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

create function pg_temp.utc(p_times time[], p_days smallint[], p_starts date, p_ends date, p_from date, p_to date, p_tz text)
returns text language sql as $$
  select string_agg(to_char(t at time zone 'UTC', 'MM-DD HH24:MI'), ',' order by t)
  from private.dose_times(p_times, p_days, p_starts, p_ends, p_from, p_to, p_tz) t
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
update public.profiles set timezone = 'America/Costa_Rica' where owner_id = :'a';
select (now() at time zone 'America/Costa_Rica')::date as today \gset

-- ---------- schedule expansion (pure) ----------
select is(pg_temp.utc('{08:00}', null, '2027-03-13', '2027-03-15', '2027-03-01', '2027-03-31', 'America/New_York'),
  '03-13 13:00,03-14 12:00,03-15 12:00', '08:00 stays 08:00 local across the daylight-saving change');
select is(pg_temp.utc('{08:00,20:00}', null, '2026-12-14', null, '2026-12-14', '2026-12-14', 'America/Costa_Rica'),
  '12-14 14:00,12-15 02:00', 'twice a day; 20:00 in Costa Rica is the next UTC day');
select is(pg_temp.utc('{09:00}', '{1,3,5}', '2026-12-13', null, '2026-12-13', '2026-12-19', 'UTC'),
  '12-14 09:00,12-16 09:00,12-18 09:00', 'specific days: Monday, Wednesday, Friday only');
select is(pg_temp.utc('{09:00}', null, '2026-12-10', '2026-12-12', '2026-12-11', '2026-12-20', 'UTC'),
  '12-11 09:00,12-12 09:00', 'bounded by both the window and the end date');

-- ---------- medications and doses ----------
insert into public.medications (owner_id, name, dose, times, starts_on)
  values (:'a', 'Amoxicillin', '500 mg', '{08:00,20:00}', :'today') returning id as med \gset
select is((select count(*)::int from public.medication_doses where medication_id = :'med'), 28,
  'a new medication gets its next 14 days of doses (2 a day)');
select is((select to_char(min(due_at) at time zone 'America/Costa_Rica', 'HH24:MI') from public.medication_doses where medication_id = :'med'),
  '08:00', 'doses are due at the local times');
select pg_temp.act_as(:'a', 'aal2');
select is(public.ensure_medication_doses(), 0, 'topping up again adds nothing: doses are never duplicated');
reset role;

update public.medication_doses set status = 'taken', marked_at = now()
  where medication_id = :'med' and due_at = (select max(due_at) from public.medication_doses where medication_id = :'med')
  returning id as last_dose \gset
update public.medications set times = '{09:00}' where id = :'med';
select is((select count(*)::int from public.medication_doses
  where medication_id = :'med' and due_at > now() and status = 'pending'
    and to_char(due_at at time zone 'America/Costa_Rica', 'HH24:MI') = '08:00'), 0,
  'changing the schedule replaces future pending doses');
select ok((select count(*) >= 13 from public.medication_doses where medication_id = :'med'
  and to_char(due_at at time zone 'America/Costa_Rica', 'HH24:MI') = '09:00'), 'with doses at the new time');
select is((select status from public.medication_doses where id = :'last_dose'), 'taken', 'a dose already marked taken is kept');

select throws_ok(format($$ update public.medication_doses set status = 'pending' where id = %L $$, :'last_dose'),
  '23514', null, 'status and marked_at change together: a pending dose has no marked time');
select throws_ok(format($$ insert into public.medications (owner_id, name, dose, times, starts_on, ends_on)
  values (%L, 'X', '1', '{08:00}', '2026-12-10', '2026-12-01') $$, :'a'), '23514', null, 'the end date cannot come before the start');
select throws_ok(format($$ insert into public.medications (owner_id, name, dose, times, days, starts_on)
  values (%L, 'X', '1', '{08:00}', '{7}', current_date) $$, :'a'), '23514', null, 'weekdays are 0 (Sunday) to 6');

select pg_temp.act_as(:'a', 'aal2');
select ok((select bool_and((due_at at time zone 'America/Costa_Rica')::date = :'today'::date and name = 'Amoxicillin')
  from public.doses_today), 'today''s doses are those due on the owner''s local date, with the medication name');
reset role;

update public.medications set archived_at = now() where id = :'med';
select is((select count(*)::int from public.medication_doses where medication_id = :'med' and due_at > now() and status = 'pending'), 0,
  'archiving a medication removes its future pending doses');

-- ---------- appointments (SPEC #13) ----------
insert into public.appointments (owner_id, starts_at, provider, category, reason)
  values (:'a', now() + interval '3 days', 'Dr. Mora', 'medical', 'Checkup') returning id as appt \gset
select is((select remind_before from public.appointments where id = :'appt'), '{1440,60}'::int[],
  'reminders default to 1 day and 1 hour before');
select throws_ok(format($$ insert into public.appointments (owner_id, starts_at, provider, category, remind_before)
  values (%L, now(), 'X', 'other', '{1}') $$, :'a'), '23514', null, 'a reminder lead time is 5 minutes to 30 days');
select throws_ok(format($$ insert into public.appointments (owner_id, starts_at, provider, category, is_cleaning)
  values (%L, now(), 'X', 'medical', true) $$, :'a'), '23514', null, 'only a dental appointment can be a cleaning');

-- ---------- dental (SPEC #14) ----------
select pg_temp.act_as(:'a', 'aal2');
select is((select interval_months::text || ' ' || coalesce(last_cleaning_on::text, 'none') from public.dental_status), '6 none',
  'no cleaning yet: the default 6-month interval and nothing due');
reset role;
insert into public.appointments (owner_id, starts_at, provider, category, is_cleaning) values
  (:'a', '2026-06-10 10:00-06', 'Dra. Solís', 'dental', true),
  (:'a', '2026-08-01 10:00-06', 'Dra. Solís', 'dental', false),   -- a filling, not a cleaning
  (:'a', now() + interval '30 days', 'Dra. Solís', 'dental', true); -- booked, not done yet
select pg_temp.act_as(:'a', 'aal2');
select is((select last_cleaning_on || ' ' || next_cleaning_due from public.dental_status), '2026-06-10 2026-12-10',
  'SPEC #14: a cleaning on 10 June with a 6-month interval is next due on 10 December');
reset role;
insert into public.dental_settings (owner_id, cleaning_interval_months) values (:'a', 3);
select pg_temp.act_as(:'a', 'aal2');
select is((select next_cleaning_due::text from public.dental_status), '2026-09-10', 'the interval is the owner''s to set');
reset role;

-- ---------- isolation ----------
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.appointments) + (select count(*)::int from public.medications)
  + (select count(*)::int from public.medication_doses) + (select count(*)::int from public.dental_settings)
  + (select count(*)::int from public.doses_today), 0, 'B sees none of A''s care data');
select throws_ok(format($$ insert into public.medication_doses (owner_id, medication_id, due_at) values (%L, %L, now()) $$, :'b', :'med'),
  '23503', null, 'B cannot add a dose to A''s medication (composite FK)');
select is(public.ensure_medication_doses(), 0, 'B topping up doses never touches A''s medications');
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.medications) + (select count(*)::int from public.appointments), 0,
  'an aal1 session sees no medications or appointments');
reset role;
select ok(not has_function_privilege('anon', 'public.ensure_medication_doses()', 'execute')
  and not has_table_privilege('anon', 'public.dental_status', 'select'), 'anon can neither top up doses nor read dental status');

select * from finish();
rollback;
