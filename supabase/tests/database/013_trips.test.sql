-- BEHAVIORAL TEST: Trips (step 5). Book-secured like the ledger, so a trip
-- link on an expense can never point into another book. Fixtures follow
-- SPEC §9 #8 (trip, itinerary, booking, packing) and #9 (trip budget).
begin;
select plan(32);

-- ---------- helpers ----------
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
select id as book from public.books where owner_id = :'a' \gset
select id as book_b from public.books where owner_id = :'b' \gset
select (now() at time zone 'UTC')::date as today \gset

-- ---------- fixtures (as postgres) ----------
update public.books set base_currency = 'CRC' where id = :'book';
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Wants', 'wants', :'a')
  returning id as bucket \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'bucket', 'Food', 'expense', :'a')
  returning id as food \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'bucket', 'Lodging', 'expense', :'a')
  returning id as lodging \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'bucket', 'Fun', 'expense', :'a')
  returning id as fun \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Checking', 'CRC', 'checking', :'a')
  returning id as checking \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Cash', 'CRC', 'cash', :'a')
  returning id as cash \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book_b', 'Wants', 'wants', :'b')
  returning id as bucket_b \gset
insert into public.trips (book_id, name, destinations, starts_on, ends_on, created_by)
  values (:'book_b', 'B trip', '{Lima}', :'today'::date + 3, :'today'::date + 5, :'b')
  returning id as trip_b \gset
insert into public.packing_templates (book_id, name, created_by) values (:'book_b', 'B list', :'b')
  returning id as template_b \gset
insert into public.packing_template_items (book_id, template_id, name, position, created_by)
  values (:'book_b', :'template_b', 'B secret item', 1, :'b');

select pg_temp.act_as(:'a', 'aal2');

-- ---------- 1. trips and the four statuses ----------
insert into public.trips (book_id, name, destinations, starts_on, ends_on, local_currency)
  values (:'book', 'Japan', '{Tokyo,Kyoto}', :'today'::date + 30, :'today'::date + 39, 'JPY')
  returning id as japan \gset
select is((select status from public.trip_overview where trip_id = :'japan'), 'planning',
  'a dated trip stays planning until it is confirmed');

update public.trips set confirmed_at = now() where id = :'japan';
select results_eq(
  format('select status, days_until from public.trip_overview where trip_id = %L', :'japan'),
  $$values ('upcoming'::text, 30)$$,
  'once confirmed, a future trip is upcoming with a countdown in days');

insert into public.trips (book_id, name, destinations, starts_on, ends_on, confirmed_at)
  values (:'book', 'Beach', '{Tamarindo}', :'today'::date - 1, :'today'::date + 1, now())
  returning id as beach \gset
select is((select status from public.trip_overview where trip_id = :'beach'), 'in_progress',
  'a confirmed trip covering today is in progress');

insert into public.trips (book_id, name, destinations, starts_on, ends_on)
  values (:'book', 'Old idea', '{Paris}', :'today'::date - 20, :'today'::date - 10)
  returning id as old \gset
select is((select status from public.trip_overview where trip_id = :'old'), 'past',
  'a trip whose dates are over is past, confirmed or not');

select throws_ok(
  format($$insert into public.trips (book_id, name, destinations, starts_on, ends_on)
           values (%L, 'Backwards', '{X}', %L::date, %L::date - 1)$$, :'book', :'today', :'today'),
  '23514', null, 'a trip cannot end before it starts');
select throws_ok(
  format($$insert into public.trips (book_id, name, destinations, starts_on, ends_on)
           values (%L, 'Nowhere', '{}', %L::date, %L::date)$$, :'book', :'today', :'today'),
  '23514', null, 'a trip needs at least one destination');
select throws_ok(
  format($$insert into public.trips (book_id, name, destinations, starts_on, ends_on, local_currency)
           values (%L, 'Bad cur', '{X}', %L::date, %L::date, 'yen')$$, :'book', :'today', :'today'),
  '23514', null, 'the local currency is a 3-letter code');

-- ---------- 2. itinerary (SPEC #8: at least two days) ----------
insert into public.trip_itinerary_items (book_id, trip_id, day, starts_at, title, location) values
  (:'book', :'japan', :'today'::date + 30, '15:00', 'Check in', 'Shinjuku'),
  (:'book', :'japan', :'today'::date + 30, '09:00', 'Land at Narita', 'NRT'),
  (:'book', :'japan', :'today'::date + 31, null,    'Free day', null);
select results_eq(
  format($$select title from public.trip_itinerary_items where trip_id = %L
           order by day, starts_at nulls last, created_at$$, :'japan'),
  $$values ('Land at Narita'::text), ('Check in'), ('Free day')$$,
  'itinerary items span two days and order by time within a day');
select throws_ok(
  format($$insert into public.trip_itinerary_items (book_id, trip_id, day, title)
           values (%L, %L, %L::date + 40, 'After the trip')$$, :'book', :'japan', :'today'),
  '23514', null, 'an itinerary day must fall inside the trip dates');
select throws_ok(
  format($$insert into public.trip_itinerary_items (book_id, trip_id, day, title)
           values (%L, %L, %L::date + 30, '')$$, :'book', :'japan', :'today'),
  '23514', null, 'an itinerary item needs a title');

-- ---------- 3. bookings ----------
insert into public.trip_bookings (book_id, trip_id, kind, provider, confirmation_code, starts_at, ends_at, url)
  values (:'book', :'japan', 'flight', 'ANA', 'X7K2Q', now() + interval '30 days', now() + interval '30 days 14 hours',
          'https://www.ana.co.jp');
select is((select count(*)::int from public.trip_bookings where trip_id = :'japan'), 1, 'a flight booking is stored');
select throws_ok(
  format($$insert into public.trip_bookings (book_id, trip_id, kind, provider) values (%L, %L, 'train', 'JR')$$,
         :'book', :'japan'),
  '23514', null, 'booking type is flight, lodging, car or other');
select throws_ok(
  format($$insert into public.trip_bookings (book_id, trip_id, kind, provider, url)
           values (%L, %L, 'other', 'X', 'javascript:alert(1)')$$, :'book', :'japan'),
  '23514', null, 'a booking link must be http(s)');
select throws_ok(
  format($$insert into public.trip_bookings (book_id, trip_id, kind, provider, starts_at, ends_at)
           values (%L, %L, 'car', 'Hertz', now(), now() - interval '1 hour')$$, :'book', :'japan'),
  '23514', null, 'a booking cannot end before it starts');

-- ---------- 4. packing: templates copied onto a trip (SPEC #8) ----------
insert into public.packing_templates (book_id, name) values (:'book', 'Beach') returning id as beach_list \gset
insert into public.packing_template_items (book_id, template_id, name, position) values
  (:'book', :'beach_list', 'Sunscreen', 1), (:'book', :'beach_list', 'Swimsuit', 2), (:'book', :'beach_list', 'Hat', 3);
select is(public.copy_packing_template(:'beach', :'beach_list'), 3, 'copying a template adds its items to the trip');
select is(public.copy_packing_template(:'beach', :'beach_list'), 0, 'copying it again adds nothing twice');
select results_eq(
  format('select name, packed from public.trip_packing_items where trip_id = %L order by position', :'beach'),
  $$values ('Sunscreen'::text, false), ('Swimsuit', false), ('Hat', false)$$,
  'copied items keep the template order and start unpacked');
update public.trip_packing_items set packed = true where trip_id = :'beach' and name = 'Hat';
select is((select packed from public.trip_packing_items where trip_id = :'beach' and name = 'Hat'), true,
  'an item is checked off per trip');
select is((select count(*)::int from public.packing_template_items where template_id = :'beach_list'), 3,
  'checking off a trip item leaves the template untouched');
select is(public.copy_packing_template(:'beach', :'template_b'), 0, 'another book''s template copies nothing');

-- ---------- 5. trip budget (SPEC #9) ----------
insert into public.trip_budget_lines (book_id, trip_id, category_id, planned_amount) values
  (:'book', :'japan', :'food', 60000), (:'book', :'japan', :'lodging', 200000);
select throws_ok(
  format($$insert into public.trip_budget_lines (book_id, trip_id, category_id, planned_amount)
           values (%L, %L, %L, 1)$$, :'book', :'japan', :'food'),
  '23505', null, 'one planned amount per category per trip');

-- 20,000 CRC + 100 USD at 500 in Food; 5,000 CRC in Fun (unplanned); one Food expense not on the trip.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, trip_id) values
  (:'book', 'expense', :'today', 20000, 'CRC', 1,   :'food', :'japan'),
  (:'book', 'expense', :'today', 100,   'USD', 0.002, :'food', :'japan'),
  (:'book', 'expense', :'today', 5000,  'CRC', 1,   :'fun',  :'japan'),
  (:'book', 'expense', :'today', 999,   'CRC', 1,   :'food', null);
select results_eq(
  format($$select category_name, planned, actual from public.trip_budget where trip_id = %L order by category_name$$, :'japan'),
  $$values ('Food'::text, 60000.00::numeric, 70000.00::numeric),
           ('Fun', 0.00, 5000.00),
           ('Lodging', 200000.00, 0.00)$$,
  'trip budget: planned vs actual per category, converted to the home currency');
select results_eq(
  format('select planned_total, actual_total, currency from public.trip_overview where trip_id = %L', :'japan'),
  $$values (260000.00::numeric, 75000.00::numeric, 'CRC'::text)$$,
  'trip totals in the book''s home currency; expenses off the trip do not count');

-- ---------- 6. the trip link on transactions ----------
select throws_ok(
  format($$insert into public.transactions (book_id, kind, occurred_on, amount, currency, category_id, trip_id)
           values (%L, 'expense', %L, 1, 'CRC', %L, %L)$$, :'book', :'today', :'food', :'trip_b'),
  '23503', null, 'an expense cannot be linked to another book''s trip');
select throws_ok(
  format($$insert into public.transactions (book_id, kind, occurred_on, amount, currency, account_id, to_account_id, to_amount, trip_id)
           values (%L, 'transfer', %L, 1, 'CRC', %L, %L, 1, %L)$$, :'book', :'today', :'checking', :'cash', :'japan'),
  '23514', 'new row for relation "transactions" violates check constraint "transactions_trip_by_kind"',
  'only income and expenses carry a trip');

delete from public.trips where id = :'japan';
select is(
  (select count(*)::int from public.transactions where book_id = :'book' and category_id = :'food' and trip_id is null),
  3, 'deleting a trip keeps its expenses in Finances, unlinked');
select is((select count(*)::int from public.trip_itinerary_items where trip_id = :'japan'), 0,
  'deleting a trip removes its itinerary');

-- ---------- 7. isolation ----------
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.trip_overview), 1, 'B sees only B''s own trip');
select throws_ok(
  format($$insert into public.trips (book_id, name, destinations, starts_on, ends_on)
           values (%L, 'Intrusion', '{X}', %L::date, %L::date)$$, :'book', :'today', :'today'),
  '42501', null, 'B cannot create a trip in A''s book');
select is((select count(*)::int from public.trip_packing_items), 0, 'B cannot read A''s packing list');

select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.trips), 0, 'without MFA, no trips are readable');

reset role;
set local role anon;
select throws_ok('select count(*) from public.trips', '42501', null, 'anon cannot read trips');
reset role;

select * from finish();
rollback;
