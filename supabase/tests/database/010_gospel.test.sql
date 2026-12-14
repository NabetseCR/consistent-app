-- BEHAVIORAL TEST: Gospel. Study streaks evaluated in the owner's time zone
-- (SPEC §9 #16), reading-plan progress (#17), journal search by text and tag
-- (#18), Bible references checked against the canon, and owner isolation.
begin;
select plan(25);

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

create function pg_temp.study(p_owner uuid, p_on date) returns void language sql as $$
  insert into public.study_entries (owner_id, studied_on, book_code, chapter) values (p_owner, p_on, 'JHN', 3)
$$;

insert into private.allowed_emails (email) values ('a@test.local'), ('b@test.local'), ('c@test.local');
select pg_temp.create_user('a@test.local') as a \gset
select pg_temp.create_user('b@test.local') as b \gset
select pg_temp.create_user('c@test.local') as c \gset

-- ---------- the canon ----------
select is((select count(*)::int from private.bible_books), 66, 'canon: 66 books');
select is((select sum(chapters)::int from private.bible_books), 1189, 'canon: 1,189 chapters');
select is((select string_agg(code, ',' order by sort_order) from private.bible_books where sort_order in (1, 40, 66)),
  'GEN,MAT,REV', 'canon: in order, Genesis first, Matthew 40th, Revelation last');

-- ---------- time zones ----------
update public.profiles set timezone = 'America/Costa_Rica' where owner_id = :'a';
select throws_ok(format($$ update public.profiles set timezone = 'Mars/Olympus' where owner_id = %L $$, :'a'), '23514', null,
  'an unknown time zone is rejected (it would break every "today")');
update public.profiles set timezone = 'Pacific/Kiritimati' where owner_id = :'b'; -- UTC+14
update public.profiles set timezone = 'Pacific/Pago_Pago'  where owner_id = :'c'; -- UTC-11
select pg_temp.act_as(:'b', 'aal2');
select is((select today from public.study_streak), (now() at time zone 'Pacific/Kiritimati')::date, 'today is the date in the owner''s time zone');
select pg_temp.act_as(:'c', 'aal2');
select isnt((select today from public.study_streak), (now() at time zone 'Pacific/Kiritimati')::date,
  'two owners 25 hours apart never share the same today');
reset role;

-- ---------- streaks (SPEC #16) ----------
select (now() at time zone 'America/Costa_Rica')::date as today \gset
select pg_temp.act_as(:'a', 'aal2');
select is((select current_streak || '/' || longest_streak from public.study_streak), '0/0', 'no study yet: 0 and 0');
reset role;

select pg_temp.study(:'a', (:'today'::date - 2));
select pg_temp.study(:'a', (:'today'::date - 1));
select pg_temp.study(:'a', :'today'::date);
select pg_temp.study(:'a', :'today'::date); -- two entries on one day count once
select pg_temp.act_as(:'a', 'aal2');
select is((select current_streak || '/' || longest_streak from public.study_streak), '3/3', 'SPEC #16: 3 consecutive days is a streak of 3');
reset role;

-- Move those 3 days back by 4: they end 3 days ago, so the streak is broken.
update public.study_entries set studied_on = studied_on - 4 where owner_id = :'a';
select pg_temp.act_as(:'a', 'aal2');
select is((select current_streak || '/' || longest_streak from public.study_streak), '0/3',
  'SPEC #16: a skipped day resets the streak to 0; the longest stays 3');
reset role;

select pg_temp.study(:'a', (:'today'::date - 1));
select pg_temp.act_as(:'a', 'aal2');
select is((select current_streak from public.study_streak), 1,
  'studied yesterday, not yet today: the streak is still alive at 1');
reset role;

select pg_temp.study(:'a', (:'today'::date + 1));
select pg_temp.act_as(:'a', 'aal2');
select is((select current_streak || '/' || last_studied_on::text from public.study_streak), '1/' || (:'today'::date - 1)::text,
  'a future-dated entry does not count yet');
reset role;

-- ---------- references ----------
select lives_ok(format($$ insert into public.study_entries (owner_id, studied_on, book_code, chapter, verses, minutes)
  values (%L, current_date, 'GEN', 50, '1-26', 20) $$, :'a'), 'Genesis 50:1-26 is a valid reference');
select throws_ok(format($$ insert into public.study_entries (owner_id, studied_on, book_code, chapter)
  values (%L, current_date, 'GEN', 51) $$, :'a'), '23514', null, 'Genesis has no chapter 51');
select throws_ok(format($$ insert into public.study_entries (owner_id, studied_on, book_code, chapter)
  values (%L, current_date, 'XYZ', 1) $$, :'a'), '23514', null, 'an unknown book is rejected');
select throws_ok(format($$ insert into public.study_entries (owner_id, studied_on, book_code, chapter, verses)
  values (%L, current_date, 'JHN', 3, 'sixteen') $$, :'a'), '23514', null, 'verses must look like 16, 1-5 or 1-5, 9');

-- ---------- reading plans (SPEC #17) ----------
insert into public.reading_plans (owner_id, name) values (:'a', 'Gospel of Mark') returning id as plan \gset
insert into public.reading_plan_items (owner_id, plan_id, position, book_code, chapter)
  select :'a', :'plan', n, 'MRK', n from generate_series(1, 10) n;
update public.reading_plan_items set done_at = now() where plan_id = :'plan' and position in (1, 2, 3);
select pg_temp.act_as(:'a', 'aal2');
select is((select pct from public.reading_plan_progress where plan_id = :'plan'), 30.00, 'SPEC #17: 3 of 10 done is 30.00%');
select is((select next_book || ' ' || next_chapter from public.reading_plan_progress where plan_id = :'plan'), 'MRK 4',
  'the next item is the first one not done, in order');
reset role;
select throws_ok(format($$ insert into public.reading_plan_items (owner_id, plan_id, position, book_code, chapter)
  values (%L, %L, 11, 'MRK', 17) $$, :'a', :'plan'), '23514', null, 'plan items are checked against the canon too');

-- ---------- journal (SPEC #18) ----------
insert into public.journal_entries (owner_id, written_on, body, tags) values
  (:'a', current_date, 'Faith is not a perfect knowledge of things.', '{faith,prayer}'),
  (:'a', current_date, 'Grateful for answered prayers today.', '{gratitude}');
select pg_temp.act_as(:'a', 'aal2');
select is((select count(*)::int from public.journal_entries where search @@ websearch_to_tsquery('english', 'knowledge')), 1,
  'SPEC #18: entries are found by a word in their text');
select is((select count(*)::int from public.journal_entries where search @@ websearch_to_tsquery('english', 'prayer')), 1,
  'text search matches word forms: "prayer" finds "answered prayers"');
select is((select count(*)::int from public.journal_entries where tags @> '{faith}'), 1, 'SPEC #18: entries are found by tag');

-- ---------- isolation ----------
select pg_temp.act_as(:'b', 'aal2');
select is((select count(*)::int from public.study_entries) + (select count(*)::int from public.journal_entries)
  + (select count(*)::int from public.reading_plans) + (select count(*)::int from public.reading_plan_items), 0,
  'B sees none of A''s study entries, journal, plans or items');
select throws_ok(format($$ insert into public.reading_plan_items (owner_id, plan_id, position, book_code, chapter)
  values (%L, %L, 1, 'MRK', 1) $$, :'b', :'plan'), '23503', null, 'B cannot attach an item to A''s plan: the composite FK rejects it, not a uniqueness clash that leaks it exists');
select pg_temp.act_as(:'a', 'aal1');
select is((select count(*)::int from public.study_entries) + (select count(*)::int from public.study_streak), 0,
  'an aal1 session sees no study entries and no streak');

reset role;
select ok(not has_table_privilege('anon', 'public.study_streak', 'select')
  and not has_table_privilege('anon', 'public.reading_plan_progress', 'select'), 'anon cannot read the Gospel views');

select * from finish();
rollback;
