-- =============================================================================
-- Step 7: push reminders, part 2. What is due, once.
--
-- claim_due_reminders() is called every few minutes by the send-push function
-- (cron mode, secret key). It returns the dose and appointment reminders that
-- fell due in the last 30 minutes and records each one, so a reminder is never
-- sent twice even if calls overlap. Text is generic by the owner's choice: no
-- medication names or providers on the lock screen.
-- =============================================================================

-- Which reminders went out. Private: never exposed through the API.
create table private.sent_reminders (
  kind     text not null check (kind in ('dose', 'appointment')),
  ref_id   uuid not null,
  fire_at  timestamptz not null,
  owner_id uuid not null references public.profiles (owner_id) on delete cascade,
  sent_at  timestamptz not null default now(),
  primary key (kind, ref_id, fire_at)
);
revoke all on private.sent_reminders from public, anon, authenticated, service_role;
grant select, insert, delete on private.sent_reminders to service_role;

create function public.claim_due_reminders(p_now timestamptz default now())
returns table (owner_id uuid, kind text, title text, body text, url text, tag text)
language plpgsql
-- Invoker, like every function here: only the service role may execute it
-- (grants below), and the service role already bypasses RLS to read every
-- owner's doses and appointments.
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  o uuid;
begin
  -- Doses exist 14 days ahead once the app tops them up; do it here too, so
  -- reminders keep coming even if the app has not been opened for a while.
  for o in select distinct s.owner_id from public.push_subscriptions s loop
    perform private.insert_doses(o, null);
  end loop;

  delete from private.sent_reminders where fire_at < p_now - interval '2 days';

  return query
  with due_doses as (
    select d.id, d.owner_id, d.due_at
    from public.medication_doses d
    join public.medications m on m.id = d.medication_id and m.owner_id = d.owner_id
    where d.status = 'pending' and m.archived_at is null
      and d.due_at > p_now - interval '30 minutes' and d.due_at <= p_now
      and exists (select 1 from public.push_subscriptions s where s.owner_id = d.owner_id)
  ),
  claimed_doses as (
    insert into private.sent_reminders (kind, ref_id, fire_at, owner_id)
    select 'dose', id, due_at, owner_id from due_doses
    on conflict do nothing
    returning owner_id, fire_at
  ),
  due_appointments as (
    select a.id, a.owner_id, a.starts_at - make_interval(mins => r) as fire_at
    from public.appointments a
    cross join lateral unnest(a.remind_before) r
    where a.starts_at > p_now
      and a.starts_at - make_interval(mins => r) > p_now - interval '30 minutes'
      and a.starts_at - make_interval(mins => r) <= p_now
      and exists (select 1 from public.push_subscriptions s where s.owner_id = a.owner_id)
  ),
  claimed_appointments as (
    insert into private.sent_reminders (kind, ref_id, fire_at, owner_id)
    select 'appointment', id, fire_at, owner_id from due_appointments
    on conflict do nothing
    returning ref_id, fire_at
  )
  -- Several doses at the same time make one notification.
  select c.owner_id, 'dose'::text, 'ConsistentApp'::text,
    case when count(*) = 1 then 'Medication due at ' else count(*) || ' medications due at ' end
      || to_char(c.fire_at at time zone p.timezone, 'HH24:MI'),
    '/'::text,
    'dose-' || extract(epoch from c.fire_at)::bigint
  from claimed_doses c
  join public.profiles p on p.owner_id = c.owner_id
  group by c.owner_id, c.fire_at, p.timezone
  union all
  select a.owner_id, 'appointment'::text, 'ConsistentApp'::text,
    'Appointment '
      || case (a.starts_at at time zone p.timezone)::date - (p_now at time zone p.timezone)::date
           when 0 then 'today'
           when 1 then 'tomorrow'
           else 'on ' || to_char(a.starts_at at time zone p.timezone, 'Dy, Mon FMDD')
         end
      || ' at ' || to_char(a.starts_at at time zone p.timezone, 'HH24:MI'),
    '/health/care'::text,
    'appointment-' || a.id || '-' || extract(epoch from c.fire_at)::bigint
  from claimed_appointments c
  join public.appointments a on a.id = c.ref_id
  join public.profiles p on p.owner_id = a.owner_id;
end;
$$;

revoke all on function public.claim_due_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(timestamptz) to service_role;
-- The dose top-up and the log live in private (insert_doses already grants
-- execute to service_role).
grant usage on schema private to service_role;
