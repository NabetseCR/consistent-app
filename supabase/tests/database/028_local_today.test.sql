-- BEHAVIORAL TEST: "today" in Finances is the owner's local date, not UTC's.
-- After 18:00 in Costa Rica it is already tomorrow in UTC: a new account opened
-- "tomorrow" and left out the movements logged that day.
--
-- The owner here lives where the date differs from UTC's right now, so these
-- tests fail on a UTC "today" at any hour: UTC+14 is a day ahead from 10:00 UTC
-- on, and UTC-12 a day behind before 12:00 UTC.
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
select id as book from public.books where owner_id = :'a' \gset
update public.books set base_currency = 'USD' where id = :'book';
select case when (now() at time zone 'Pacific/Kiritimati')::date <> (now() at time zone 'UTC')::date
            then 'Pacific/Kiritimati' else 'Etc/GMT+12' end as zone \gset
update public.profiles set timezone = :'zone' where owner_id = :'a';
select (now() at time zone :'zone')::date as today \gset
select isnt(:'today'::date, (now() at time zone 'UTC')::date, 'the owner''s date is not UTC''s (the tests below mean something)');

select pg_temp.act_as(:'a', 'aal2');
select is(private.today(), :'today'::date, 'today is the date in the caller''s zone');

-- ---------- a new account opens today ----------
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Colones', 'CRC', 'checking') returning id as crc \gset
insert into public.accounts (book_id, name, currency, kind) values (:'book', 'Dollars', 'USD', 'checking') returning id as usd \gset
select is((select opening_on from public.accounts where id = :'crc'), :'today'::date, 'a new account opens on the owner''s date');

-- ---------- the balance converts at today's rate ----------
update public.accounts set opening_balance = 1000 where id = :'crc';
insert into public.fx_rates (book_id, currency, quote, valid_from)
  select :'book', 'CRC', q, :'today'::date + d from (values (-1, 400), (0, 500), (1, 800)) v (d, q);
select is((select balance_base from public.balances_in_base(:'book') where account_id = :'crc'), 2.00::numeric(14,2),
  'a balance converts at the rate of the owner''s date');

-- ---------- the projection starts today ----------
insert into public.buckets (book_id, name, kind, target_pct) values (:'book', 'Needs', 'needs', 50) returning id as needs \gset
insert into public.categories (book_id, bucket_id, name, kind) values (:'book', :'needs', 'Rent', 'expense') returning id as rent \gset
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, ends_on)
  select :'book', n, 'expense', a, 'USD', :'usd', :'rent', 'days', :'today'::date + d, :'today'::date + d
  from (values ('Yesterday', 70, -1), ('Today', 30, 0)) v (n, a, d);
select is((select outflow from public.balance_projection(:'book', 1)), 30.00::numeric(14,2),
  'an item due on the owner''s date is still ahead, and one from the day before is not');
reset role;

-- ---------- everything else ----------
select pg_temp.act_as(:'b', 'aal2');
select is(private.today(), (now() at time zone 'UTC')::date, 'another owner''s zone changes nothing: B is still on the UTC default');
reset role;
select is(private.today(), (now() at time zone 'UTC')::date, 'without a user (seeds, jobs) today is the UTC date');
select ok(not has_function_privilege('anon', 'private.today()', 'execute'), 'anon cannot call it');

-- The month windows (finance_health, distributions, goals) only differ on the
-- last evening of a month, so the catalog is checked instead: nothing in the
-- database may read the server's date.
select is_empty($$
  select 'function ' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosrc ~* 'current_date'
  union all
  select 'view ' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('v', 'm') and pg_get_viewdef(c.oid) ~* 'current_date'
  union all
  select 'default ' || d.adrelid::regclass from pg_attrdef d join pg_class c on c.oid = d.adrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and pg_get_expr(d.adbin, d.adrelid) ~* 'current_date'
$$, 'no function, view or column default uses current_date (the UTC date): use private.today()');

select * from finish();
rollback;
