-- HEALTH LOG (step 4, part 1): exercise entries and daily habits.
--
-- Owner-secured like Gospel. "Today" for habits is the date in the owner's
-- profiles.timezone (SPEC §10); days the user picks are plain local dates.
-- Weeks start on Sunday, matching the app's calendars.

-- ---------------------------------------------------------------------------
-- 1. Exercise
-- ---------------------------------------------------------------------------
create table public.exercise_entries (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  done_on    date not null,
  kind       text not null check (length(kind) between 1 and 40),
  minutes    int  not null check (minutes between 1 and 1440),
  intensity  text check (intensity in ('light', 'moderate', 'vigorous')),
  notes      text check (length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index exercise_entries_owner_done_on_idx on public.exercise_entries (owner_id, done_on);

-- ---------------------------------------------------------------------------
-- 2. Habits: yes/no (goal is always 1) or a count with a daily goal
-- ---------------------------------------------------------------------------
create table public.habits (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  name        text not null check (length(name) between 1 and 60),
  kind        text not null check (kind in ('check', 'count')),
  goal        int  not null default 1,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint habits_goal_by_kind check ((kind = 'check' and goal = 1) or (kind = 'count' and goal between 1 and 1000)),
  unique (owner_id, name),
  unique (id, owner_id)
);

-- One row per habit and day; the app sets its count (a yes/no check-in is 1).
create table public.habit_checkins (
  owner_id   uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  habit_id   uuid not null,
  day        date not null,
  count      int  not null check (count between 0 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- owner_id first: a duplicate-key error must never reveal another owner's habit.
  primary key (owner_id, habit_id, day),
  foreign key (habit_id, owner_id) references public.habits (id, owner_id) on delete cascade
);

select private.secure_owned_table('public.exercise_entries');
select private.secure_owned_table('public.habits');
select private.secure_owned_table('public.habit_checkins');

create trigger exercise_entries_set_updated_at before update on public.exercise_entries
  for each row execute function private.set_updated_at();
create trigger habits_set_updated_at before update on public.habits
  for each row execute function private.set_updated_at();
create trigger habit_checkins_set_updated_at before update on public.habit_checkins
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Views (security_invoker: RLS of the caller applies)
-- ---------------------------------------------------------------------------
-- SPEC §9 #10: minutes per Sunday-first week.
create view public.exercise_weeks with (security_invoker = true) as
select
  owner_id,
  done_on - extract(dow from done_on)::int as week_start,
  sum(minutes)::int                        as minutes,
  count(*)::int                            as sessions
from public.exercise_entries
group by owner_id, done_on - extract(dow from done_on)::int;

-- Every check-in day with whether it met the goal: the calendar view (#11).
create view public.habit_days with (security_invoker = true) as
select c.owner_id, c.habit_id, c.day, c.count, h.goal, c.count >= h.goal as complete
from public.habit_checkins c
join public.habits h on h.id = c.habit_id and h.owner_id = c.owner_id;

-- Active habits with today's count, today being the owner's local date.
create view public.habit_today with (security_invoker = true) as
with tz as (select p.owner_id, (now() at time zone p.timezone)::date as today from public.profiles p)
select
  h.id as habit_id, h.owner_id, h.name, h.kind, h.goal, tz.today,
  coalesce(c.count, 0)        as count,
  coalesce(c.count, 0) >= h.goal as complete
from public.habits h
join tz on tz.owner_id = h.owner_id
left join public.habit_checkins c on c.owner_id = h.owner_id and c.habit_id = h.id and c.day = tz.today
where h.archived_at is null;

-- Completion rate over the last 30 days, or since the habit started if later.
create view public.habit_stats with (security_invoker = true) as
with w as (
  select h.id as habit_id, h.owner_id, h.goal, t.today,
         greatest((h.created_at at time zone p.timezone)::date, t.today - 29) as since
  from public.habits h
  join public.profiles p on p.owner_id = h.owner_id
  cross join lateral (select (now() at time zone p.timezone)::date as today) t
)
select
  w.habit_id, w.owner_id, w.since,
  (w.today - w.since + 1)::int as days_tracked,
  d.days_complete,
  round(d.days_complete * 100.0 / (w.today - w.since + 1), 2) as rate
from w
cross join lateral (
  select count(*)::int as days_complete
  from public.habit_checkins c
  where c.owner_id = w.owner_id and c.habit_id = w.habit_id
    and c.day between w.since and w.today and c.count >= w.goal
) d;

revoke all on public.exercise_weeks, public.habit_days, public.habit_today, public.habit_stats
  from anon, authenticated, service_role;
grant select on public.exercise_weeks, public.habit_days, public.habit_today, public.habit_stats
  to authenticated, service_role;
