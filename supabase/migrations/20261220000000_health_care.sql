-- HEALTH CARE (step 4, part 2): appointments, dental cleaning cycle,
-- medications and their individual doses.
--
-- Doses are rows, so "taken / skipped" is stored and counted in SQL. A
-- medication's schedule (local times, optional weekdays, start/end dates)
-- expands into the next 14 days of doses in the owner's time zone: on save (a
-- trigger) and whenever the app tops up (public.ensure_medication_doses). The
-- push sender (step 7) reads due doses and appointment lead times from here;
-- its notification text stays generic (SPEC §9 #15).

-- ---------------------------------------------------------------------------
-- 1. Appointments and dental settings
-- ---------------------------------------------------------------------------
create table public.appointments (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  starts_at     timestamptz not null,
  provider      text not null check (length(provider) between 1 and 100),
  category      text not null check (category in ('medical', 'dental', 'other')),
  reason        text check (length(reason) <= 200),
  notes         text check (length(notes) <= 2000),
  is_cleaning   boolean not null default false,
  -- Minutes before starts_at to remind: 5 minutes to 30 days, at most 4.
  remind_before int[] not null default '{1440,60}'
    check (cardinality(remind_before) <= 4 and 5 <= all (remind_before) and 43200 >= all (remind_before)),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint appointments_cleaning_is_dental check (not is_cleaning or category = 'dental')
);
create index appointments_owner_starts_at_idx on public.appointments (owner_id, starts_at);

create table public.dental_settings (
  owner_id                 uuid primary key default auth.uid() references public.profiles (owner_id) on delete cascade,
  cleaning_interval_months int  not null default 6 check (cleaning_interval_months between 1 and 24),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Medications and doses
-- ---------------------------------------------------------------------------
create table public.medications (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  name        text not null check (length(name) between 1 and 100),
  dose        text not null check (length(dose) between 1 and 60),
  times       time[] not null check (cardinality(times) between 1 and 8),
  -- null = every day; else weekdays 0 (Sunday) to 6.
  days        smallint[] check (cardinality(days) between 1 and 7 and 0 <= all (days) and 6 >= all (days)),
  starts_on   date not null,
  ends_on     date,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint medications_dates check (ends_on is null or ends_on >= starts_on),
  unique (id, owner_id)
);

create table public.medication_doses (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  medication_id uuid not null,
  due_at        timestamptz not null,
  status        text not null default 'pending' check (status in ('pending', 'taken', 'skipped')),
  marked_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint medication_doses_marked check ((status = 'pending') = (marked_at is null)),
  -- owner_id first: a duplicate-key error must never reveal another owner's row.
  unique (owner_id, medication_id, due_at),
  foreign key (medication_id, owner_id) references public.medications (id, owner_id) on delete cascade
);
create index medication_doses_owner_due_at_idx on public.medication_doses (owner_id, due_at);

select private.secure_owned_table('public.appointments');
select private.secure_owned_table('public.dental_settings');
select private.secure_owned_table('public.medications');
select private.secure_owned_table('public.medication_doses');

create trigger appointments_set_updated_at before update on public.appointments
  for each row execute function private.set_updated_at();
create trigger dental_settings_set_updated_at before update on public.dental_settings
  for each row execute function private.set_updated_at();
create trigger medications_set_updated_at before update on public.medications
  for each row execute function private.set_updated_at();
create trigger medication_doses_set_updated_at before update on public.medication_doses
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Schedule expansion
-- ---------------------------------------------------------------------------
-- The instants a schedule is due between p_from and p_to (local dates). Local
-- date + local time is converted in p_tz, so 08:00 stays 08:00 across DST.
create function private.dose_times(
  p_times time[], p_days smallint[], p_starts date, p_ends date, p_from date, p_to date, p_tz text
) returns setof timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select (d::date + t) at time zone p_tz
  from generate_series(greatest(p_starts, p_from), least(coalesce(p_ends, p_to), p_to), interval '1 day') d,
       unnest(p_times) t
  where p_days is null or extract(dow from d)::smallint = any (p_days)
$$;

-- Adds the next 14 days of missing doses for an owner's active medications
-- (or one of them). Idempotent. Runs with the caller's rights, so RLS applies.
create function private.insert_doses(p_owner uuid, p_medication uuid)
returns int
language sql
security invoker
set search_path = ''
as $$
  with tz as (
    select p.timezone, (now() at time zone p.timezone)::date as today
    from public.profiles p where p.owner_id = p_owner
  ),
  ins as (
    insert into public.medication_doses (owner_id, medication_id, due_at)
    select m.owner_id, m.id, t
    from public.medications m
    cross join tz
    cross join lateral private.dose_times(m.times, m.days, m.starts_on, m.ends_on, tz.today, tz.today + 13, tz.timezone) t
    where m.owner_id = p_owner and m.archived_at is null and (p_medication is null or m.id = p_medication)
    on conflict (owner_id, medication_id, due_at) do nothing
    returning 1
  )
  select count(*)::int from ins
$$;

-- A schedule change replaces future pending doses; taken or skipped ones stay.
create function private.reschedule_medication()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.medication_doses d
  where d.owner_id = new.owner_id and d.medication_id = new.id and d.status = 'pending' and d.due_at > now();
  perform private.insert_doses(new.owner_id, new.id);
  return null;
end;
$$;
create trigger medications_reschedule
  after insert or update of times, days, starts_on, ends_on, archived_at on public.medications
  for each row execute function private.reschedule_medication();

-- Called by the app when it opens Care, so the 14-day window keeps moving.
create function public.ensure_medication_doses()
returns int
language sql
security invoker
set search_path = ''
as $$
  select private.insert_doses((select auth.uid()), null)
$$;

revoke all on function private.dose_times(time[], smallint[], date, date, date, date, text) from public, anon;
revoke all on function private.insert_doses(uuid, uuid) from public, anon;
revoke all on function private.reschedule_medication() from public, anon, authenticated;
revoke all on function public.ensure_medication_doses() from public, anon;
grant execute on function private.dose_times(time[], smallint[], date, date, date, date, text) to authenticated, service_role;
grant execute on function private.insert_doses(uuid, uuid) to authenticated, service_role;
grant execute on function public.ensure_medication_doses() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Views
-- ---------------------------------------------------------------------------
-- Doses due on the owner's local today, for Care and the dashboard.
create view public.doses_today with (security_invoker = true) as
with tz as (select p.owner_id, p.timezone, (now() at time zone p.timezone)::date as today from public.profiles p)
select d.id, d.owner_id, d.medication_id, m.name, m.dose, d.due_at, d.status, d.marked_at
from public.medication_doses d
join public.medications m on m.id = d.medication_id and m.owner_id = d.owner_id
join tz on tz.owner_id = d.owner_id
where d.due_at >= (tz.today::timestamp at time zone tz.timezone)
  and d.due_at <  ((tz.today + 1)::timestamp at time zone tz.timezone);

-- SPEC §9 #14: last cleaning done (local date) and when the next one is due.
create view public.dental_status with (security_invoker = true) as
select
  p.owner_id,
  coalesce(s.cleaning_interval_months, 6) as interval_months,
  c.last_cleaning_on,
  (c.last_cleaning_on + make_interval(months => coalesce(s.cleaning_interval_months, 6)))::date as next_cleaning_due
from public.profiles p
left join public.dental_settings s on s.owner_id = p.owner_id
cross join lateral (
  select max((a.starts_at at time zone p.timezone)::date) as last_cleaning_on
  from public.appointments a
  where a.owner_id = p.owner_id and a.is_cleaning and a.starts_at <= now()
) c;

revoke all on public.doses_today, public.dental_status from anon, authenticated, service_role;
grant select on public.doses_today, public.dental_status to authenticated, service_role;
