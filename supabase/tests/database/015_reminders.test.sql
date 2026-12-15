-- BEHAVIORAL TEST: scheduled reminders (step 7 part 2). claim_due_reminders()
-- returns what is due in the last 30 minutes, once, with generic text in the
-- owner's time zone, only for owners with a device. Service role only.
begin;
select plan(16);

create function pg_temp.create_user(p_email text) returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '{}', '{}', now(), now());
  return uid;
end $$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
update public.profiles set timezone = 'America/Costa_Rica' where owner_id in (:'a', :'b'); -- UTC-6, no DST

-- A has a device; B does not.
insert into public.push_subscriptions (owner_id, endpoint, p256dh, auth) values (:'a', 'https://push.test/a', 'k', 'x');

-- Far from the real date, so the automatic dose top-up (based on now()) never lands in the window.
insert into public.medications (owner_id, name, dose, times, starts_on, ends_on) values
  (:'a', 'Vitamin D', '1 tablet', '{08:00}', '2026-06-01', '2026-06-30'),
  (:'a', 'Omega 3', '1 capsule', '{08:00}', '2026-06-01', '2026-06-30'),
  (:'b', 'Iron', '1 tablet', '{08:00}', '2026-06-01', '2026-06-30');
insert into public.medication_doses (owner_id, medication_id, due_at, status, marked_at)
select m.owner_id, m.id, d.due_at, d.status, case when d.status = 'pending' then null else now() end
from public.medications m
cross join (values
  ('2026-06-10 08:00-06'::timestamptz, 'pending'),
  ('2026-06-10 06:00-06'::timestamptz, 'pending'),  -- missed by 2 hours: too late to remind
  ('2026-06-10 09:00-06'::timestamptz, 'pending'),  -- not due yet
  ('2026-06-09 08:00-06'::timestamptz, 'taken')
) d(due_at, status);

select set_config('role', 'service_role', true);
create temp table r1 as select * from public.claim_due_reminders('2026-06-10 08:04-06');
select is((select count(*)::int from r1 where kind = 'dose'), 1, 'doses due at the same time make one reminder per owner');
select is((select body from r1 where kind = 'dose'), '2 medications due at 08:00', 'generic text, local time, no names');
select is((select owner_id from r1 where kind = 'dose'), :'a'::uuid, 'only owners with a device are reminded (B has none)');
select is((select title || ' ' || url from r1 where kind = 'dose'), 'ConsistentApp /', 'opens Home, where doses are marked');
select is((select count(*)::int from public.claim_due_reminders('2026-06-10 08:09-06')), 0, 'each reminder is sent once');
reset role;

-- A dose marked taken before its reminder goes out is not reminded.
update public.medication_doses set due_at = '2026-06-10 12:00-06' where due_at = '2026-06-10 09:00-06' and owner_id = :'a'
  and medication_id = (select id from public.medications where name = 'Vitamin D');
update public.medication_doses set status = 'taken', marked_at = now()
  where due_at = '2026-06-10 12:00-06' and owner_id = :'a';
select set_config('role', 'service_role', true);
select is((select count(*)::int from public.claim_due_reminders('2026-06-10 12:01-06')), 0, 'a dose already taken is not reminded');
select is((select body from public.claim_due_reminders('2026-06-10 09:00-06')), 'Medication due at 09:00', 'one dose: singular');
reset role;

-- An archived medication is never reminded.
update public.medications set archived_at = now() where name = 'Omega 3';
insert into public.medication_doses (owner_id, medication_id, due_at)
  select owner_id, id, '2026-06-11 08:00-06' from public.medications where name = 'Omega 3';
select set_config('role', 'service_role', true);
select is((select count(*)::int from public.claim_due_reminders('2026-06-11 08:00-06')), 0, 'archived medications are not reminded');
reset role;

-- ---------- appointments: one reminder per remind_before offset ----------
insert into public.appointments (owner_id, starts_at, provider, category, remind_before) values
  (:'a', '2026-06-20 10:15-06', 'Dr. Mora', 'medical', '{1440,60}'),
  (:'a', '2026-06-25 09:00-06', 'Dra. Solís', 'dental', '{4320}');
select set_config('role', 'service_role', true);
select is((select body from public.claim_due_reminders('2026-06-19 10:15-06') where kind = 'appointment'),
  'Appointment tomorrow at 10:15', 'a day before: tomorrow, local time, no provider');
select is((select body from public.claim_due_reminders('2026-06-20 09:20-06') where kind = 'appointment'),
  'Appointment today at 10:15', 'an hour before: today');
select is((select body || ' ' || url from public.claim_due_reminders('2026-06-22 09:00-06') where kind = 'appointment'),
  'Appointment on Thu, Jun 25 at 09:00 /health/care', 'further ahead: the date, and it opens Care');
select is((select count(*)::int from public.claim_due_reminders('2026-06-20 09:25-06')), 0, 'each offset is sent once');
select is((select count(*)::int from public.claim_due_reminders('2026-06-20 10:20-06')), 0, 'nothing after the appointment started');
reset role;

-- ---------- who may call it ----------
select ok(not has_function_privilege('authenticated', 'public.claim_due_reminders(timestamptz)', 'execute'),
  'a signed-in user cannot claim reminders (it reads every owner)');
select ok(not has_function_privilege('anon', 'public.claim_due_reminders(timestamptz)', 'execute'), 'anon cannot either');
select ok(has_function_privilege('service_role', 'public.claim_due_reminders(timestamptz)', 'execute'), 'the sender (service role) can');

select * from finish();
rollback;
