-- BEHAVIORAL TEST: Body metrics. One measurement a day, the 7-day average
-- weight, age and BMI with the WHO adult category, validation and isolation.
begin;
select plan(20);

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

-- ---------- before anything is entered ----------
select pg_temp.act_as(:'a', 'aal2');
select is((select concat_ws('|', today, coalesce(height_cm::text, '-'), coalesce(age::text, '-'), coalesce(weight_kg::text, '-'), coalesce(bmi::text, '-'), coalesce(bmi_category, '-'))
  from public.body_status), :'today' || '|-|-|-|-|-', 'an empty profile still has a status row, with nothing computed');

-- ---------- 7-day average ----------
insert into public.body_measurements (measured_on, weight_kg) values
  (:'today'::date - 10, 90), (:'today'::date - 6, 82), (:'today'::date - 3, 81), (:'today', 80);
select is((select string_agg((:'today'::date - measured_on) || '=' || week_avg, ',' order by measured_on) from public.body_trend),
  '10=90.0,6=86.0,3=81.5,0=81.0', 'the average covers the 7 days ending on each date, gaps included');
select is((select weight_kg || ' ' || week_avg || ' ' || measured_on from public.body_status), '80.00 81.0 ' || :'today',
  'status carries the latest weight and its average');
select is((select bmi from public.body_status), null, 'no BMI without a height');

-- ---------- profile, age and BMI ----------
insert into public.body_profiles (sex, birth_on, height_cm, activity)
  values ('male', (:'today'::date - interval '40 years')::date, 180, 'moderate');
select is((select age from public.body_status), 40, 'age counts the birthday itself');
update public.body_profiles set birth_on = birth_on + 1;
select is((select age from public.body_status), 39, 'and not the day before it');
select is((select bmi || ' ' || bmi_category from public.body_status), '24.7 normal', '80 kg at 180 cm is a BMI of 24.7, normal');

create function pg_temp.category(p_weight numeric) returns text language sql as $$
  update public.body_measurements set weight_kg = p_weight where measured_on = (select today from public.body_status);
  select bmi || ' ' || bmi_category from public.body_status;
$$;
update public.body_profiles set height_cm = 100;
select is(pg_temp.category(20), '20.0 normal', 'WHO bounds: 20 is normal');
select is(array[pg_temp.category(20), pg_temp.category(24.9), pg_temp.category(25), pg_temp.category(29.9), pg_temp.category(30)],
  array['20.0 normal', '24.9 normal', '25.0 overweight', '29.9 overweight', '30.0 obesity'], 'WHO bounds: overweight from 25, obesity from 30');
update public.body_profiles set height_cm = 200;
select is(array[pg_temp.category(73.6), pg_temp.category(74)], array['18.4 underweight', '18.5 normal'], 'WHO bounds: underweight below 18.5');
update public.body_profiles set birth_on = (:'today'::date - interval '19 years')::date;
select is((select bmi || ' ' || coalesce(bmi_category, '-') from public.body_status), '18.5 -', 'the adult categories do not apply below 20');

-- ---------- a date in the future never counts as the latest ----------
insert into public.body_measurements (measured_on, weight_kg) values (:'today'::date + 1, 300);
select is((select measured_on from public.body_status), :'today'::date, 'a future measurement is not the latest weight');

-- ---------- validation ----------
select throws_ok(format($$ insert into public.body_measurements (measured_on, weight_kg) values (%L, 80) $$, :'today'),
  '23505', null, 'one measurement per day');
select throws_ok($$ insert into public.body_measurements (measured_on, weight_kg) values ('2020-01-01', 19) $$,
  '23514', null, 'weight has a sane minimum');
select throws_ok($$ insert into public.body_measurements (measured_on, weight_kg, body_fat_pct) values ('2020-01-01', 80, 90) $$,
  '23514', null, 'body fat is a sane percentage');
select throws_ok($$ update public.body_profiles set activity = 'extreme' $$, '23514', null, 'activity is one of the known levels');
reset role;

-- ---------- isolation ----------
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.body_profiles) + (select count(*)::int from public.body_measurements)
  + (select count(*)::int from public.body_trend), 0, 'B sees none of A''s body data');
select is((select count(*) || ' ' || coalesce(max(weight_kg)::text, '-') from public.body_status), '1 -', 'B''s status is only B''s own, empty');
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.body_measurements) + (select count(*)::int from public.body_status), 0,
  'an aal1 session sees no body data');
reset role;
select ok(not has_table_privilege('anon', 'public.body_status', 'select')
  and not has_table_privilege('anon', 'public.body_trend', 'select'), 'anon cannot read the body views');

select * from finish();
rollback;
