-- BEHAVIORAL TEST: recurring items remind on their due day (PR 4).
-- claim_due_reminders() also returns one notification per owner at 08:00
-- local time on a day with recurring items still to record: generic text (no
-- names or amounts on the lock screen), once, only for owners with a device.
-- A date already recorded or skipped, or a paused item, does not remind.
begin;
select plan(12);

create function pg_temp.create_user(p_email text) returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '{}', '{}', now(), now());
  return uid;
end $$;

-- What the sender would get for recurring items at that moment.
create function pg_temp.claim(p_now timestamptz) returns setof text language sql as $$
  select owner_id || '|' || title || '|' || body || '|' || url || '|' || tag
  from public.claim_due_reminders(p_now) where kind = 'recurring'
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
update public.profiles set timezone = 'America/Costa_Rica' where owner_id in (:'a', :'b'); -- UTC-6, no DST
select id as book from public.books where owner_id = :'a' \gset
select id as b_book from public.books where owner_id = :'b' \gset

-- A has a device; B does not.
insert into public.push_subscriptions (owner_id, endpoint, p256dh, auth) values (:'a', 'https://push.test/a', 'k', 'x');

insert into public.accounts (book_id, name, currency, kind, created_by) values (:'book', 'Bank', 'USD', 'checking', :'a') returning id as bank \gset
insert into public.accounts (book_id, name, currency, kind, created_by) values (:'b_book', 'B bank', 'USD', 'checking', :'b') returning id as b_bank \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'book', 'Needs', 'needs', :'a') returning id as needs \gset
insert into public.buckets (book_id, name, kind, created_by) values (:'b_book', 'Needs', 'needs', :'b') returning id as b_needs \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'book', :'needs', 'Home', 'expense', :'a') returning id as cat \gset
insert into public.categories (book_id, bucket_id, name, kind, created_by) values (:'b_book', :'b_needs', 'Home', 'expense', :'b') returning id as b_cat \gset

-- Rent and Internet on the 1st; Gym on the 10th; B's rent on the 1st.
insert into public.recurring_items (book_id, name, kind, amount, currency, account_id, category_id, freq, starts_on, created_by) values
  (:'book', 'Rent', 'expense', 500, 'USD', :'bank', :'cat', 'months', '2026-06-01', :'a'),
  (:'book', 'Internet', 'expense', 40, 'USD', :'bank', :'cat', 'months', '2026-06-01', :'a'),
  (:'book', 'Gym', 'expense', 30, 'USD', :'bank', :'cat', 'months', '2026-06-10', :'a'),
  (:'b_book', 'B rent', 'expense', 400, 'USD', :'b_bank', :'b_cat', 'months', '2026-06-01', :'b');
select id as rent from public.recurring_items where book_id = :'book' and name = 'Rent' \gset
select id as internet from public.recurring_items where book_id = :'book' and name = 'Internet' \gset
select id as gym from public.recurring_items where book_id = :'book' and name = 'Gym' \gset

select set_config('role', 'service_role', true);
select is_empty($$ select pg_temp.claim('2026-07-01 07:59-06') $$, 'nothing before 08:00 local time');
select results_eq($$ select pg_temp.claim('2026-07-01 08:04-06') $$,
  array[:'a' || '|ConsistentApp|2 recurring items due today|/finances/transactions|recurring-2026-07-01'],
  'one generic notification per owner and day, no names or amounts, opening Transactions; B has no device');
select is_empty($$ select pg_temp.claim('2026-07-01 08:09-06') $$, 'each day is reminded once');
select is_empty($$ select pg_temp.claim('2026-07-02 08:00-06') $$, 'nothing on a day with nothing due');
select results_eq($$ select split_part(c, '|', 3) from pg_temp.claim('2026-07-10 08:00-06') c $$,
  array['1 recurring item due today'], 'one item: singular');
select is_empty($$ select pg_temp.claim('2026-08-01 08:31-06') $$, 'too late: more than 30 minutes after 08:00');
reset role;

-- Recorded or skipped before 08:00, or paused: no reminder.
insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id,
  recurring_item_id, recurring_due_on, created_by)
  values (:'book', 'expense', '2026-09-01', 500, 'USD', 1, :'cat', :'bank', :'rent', '2026-09-01', :'a');
insert into public.recurring_skips (book_id, item_id, due_on, created_by) values (:'book', :'internet', '2026-09-01', :'a');
update public.recurring_items set paused = true where id = :'gym';
select set_config('role', 'service_role', true);
select is_empty($$ select pg_temp.claim('2026-09-01 08:00-06') $$, 'a date already recorded or skipped is not reminded');
select is_empty($$ select pg_temp.claim('2026-09-10 08:00-06') $$, 'a paused item is not reminded');
select results_eq($$ select split_part(c, '|', 3) from pg_temp.claim('2026-10-01 08:00-06') c $$,
  array['2 recurring items due today'], 'the next month reminds again');
reset role;

-- The other reminders keep working, and the log accepts the new kind only.
select ok(exists (select 1 from pg_constraint where conname = 'sent_reminders_kind_check'
  and pg_get_constraintdef(oid) like '%recurring%'), 'the sent log accepts recurring');
select throws_ok($$ insert into private.sent_reminders (kind, ref_id, fire_at, owner_id) values ('other', gen_random_uuid(), now(), (select owner_id from public.profiles limit 1)) $$,
  '23514', null, 'and nothing else');
select ok(not has_function_privilege('authenticated', 'public.claim_due_reminders(timestamptz)', 'execute'),
  'still only the service role may claim');

select * from finish();
rollback;
