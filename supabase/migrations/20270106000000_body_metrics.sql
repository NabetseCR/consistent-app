-- BODY METRICS (roadmap C, slice 1): the body profile and dated measurements.
--
-- The profile lives in its own table, not in public.profiles: those are app
-- settings, this is health data, and only the Health area reads it.
-- Metric units. "Today" and age use the owner's profiles.timezone.

-- ---------------------------------------------------------------------------
-- 1. Body profile: what BMI and (next slice) the daily targets are computed from
-- ---------------------------------------------------------------------------
create table public.body_profiles (
  owner_id   uuid primary key default auth.uid() references public.profiles (owner_id) on delete cascade,
  -- The two values the Mifflin-St Jeor formula is defined for.
  sex        text not null check (sex in ('female', 'male')),
  birth_on   date not null check (birth_on >= '1900-01-01'),
  height_cm  numeric(4,1) not null check (height_cm between 100 and 250),
  activity   text not null check (activity in ('sedentary', 'light', 'moderate', 'active', 'very_active')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Measurements: one per day; logging the same day again replaces it
-- ---------------------------------------------------------------------------
create table public.body_measurements (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  measured_on  date not null,
  weight_kg    numeric(5,2) not null check (weight_kg between 20 and 500),
  waist_cm     numeric(4,1) check (waist_cm between 30 and 300),
  body_fat_pct numeric(3,1) check (body_fat_pct between 2 and 75),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (owner_id, measured_on)
);

select private.secure_owned_table('public.body_profiles');
select private.secure_owned_table('public.body_measurements');

create trigger body_profiles_set_updated_at before update on public.body_profiles
  for each row execute function private.set_updated_at();
create trigger body_measurements_set_updated_at before update on public.body_measurements
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Views (security_invoker: RLS of the caller applies)
-- ---------------------------------------------------------------------------
-- Every measurement with the average weight of the 7 days ending on it. Daily
-- weight swings with water and food; the average is what shows the direction.
create view public.body_trend with (security_invoker = true) as
select
  id, owner_id, measured_on, weight_kg, waist_cm, body_fat_pct,
  round(avg(weight_kg) over (
    partition by owner_id order by measured_on
    range between interval '6 days' preceding and current row
  ), 1) as week_avg
from public.body_measurements;

-- One row per owner: the latest weight (never a future date), age and BMI.
-- The category follows the rounded BMI, so it always agrees with the number
-- shown. WHO's adult bounds apply from 20; under that it uses growth charts.
create view public.body_status with (security_invoker = true) as
select
  p.owner_id, t.today, b.sex, b.birth_on, b.height_cm, b.activity, a.age,
  m.measured_on, m.weight_kg, m.week_avg, i.bmi,
  case
    when i.bmi is null or a.age < 20 then null
    when i.bmi < 18.5 then 'underweight'
    when i.bmi < 25 then 'normal'
    when i.bmi < 30 then 'overweight'
    else 'obesity'
  end as bmi_category
from public.profiles p
cross join lateral (select (now() at time zone p.timezone)::date as today) t
left join public.body_profiles b on b.owner_id = p.owner_id
cross join lateral (select extract(year from age(t.today, b.birth_on))::int as age) a
left join lateral (
  select bt.measured_on, bt.weight_kg, bt.week_avg
  from public.body_trend bt
  where bt.owner_id = p.owner_id and bt.measured_on <= t.today
  order by bt.measured_on desc
  limit 1
) m on true
cross join lateral (select round(m.weight_kg / (b.height_cm / 100) ^ 2, 1) as bmi) i;

revoke all on public.body_trend, public.body_status from anon, authenticated, service_role;
grant select on public.body_trend, public.body_status to authenticated, service_role;
