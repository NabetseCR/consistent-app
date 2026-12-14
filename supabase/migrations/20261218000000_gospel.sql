-- GOSPEL (step 3): study log with streaks, reading plans, journal.
--
-- Owner-secured (private.secure_owned_table), not book-secured: study and
-- journal entries are personal even when a household shares money later.
-- Every link between owned tables is a COMPOSITE FK (x_id, owner_id), because
-- FKs bypass RLS.
--
-- "Today" for streaks is the date in the owner's profiles.timezone, never the
-- server's (SPEC §10). Dates the user picks (studied_on, written_on) are plain
-- local dates.

-- ---------------------------------------------------------------------------
-- 1. The canon: 66 books, private reference data
-- ---------------------------------------------------------------------------
-- In `private` so the API cannot reach it (the 001 catalog guard requires every
-- public table to be owner- or book-secured). The app ships the same list as a
-- static file; both sides are tested to 66 books and 1,189 chapters.
create table private.bible_books (
  code       text primary key check (code ~ '^[1-3A-Z][A-Z0-9]{2}$'),
  name       text not null unique,
  chapters   int  not null check (chapters between 1 and 150),
  sort_order int  not null unique check (sort_order between 1 and 66)
);
insert into private.bible_books (sort_order, code, name, chapters) values
  (1,'GEN','Genesis',50),(2,'EXO','Exodus',40),(3,'LEV','Leviticus',27),(4,'NUM','Numbers',36),(5,'DEU','Deuteronomy',34),
  (6,'JOS','Joshua',24),(7,'JDG','Judges',21),(8,'RUT','Ruth',4),(9,'1SA','1 Samuel',31),(10,'2SA','2 Samuel',24),
  (11,'1KI','1 Kings',22),(12,'2KI','2 Kings',25),(13,'1CH','1 Chronicles',29),(14,'2CH','2 Chronicles',36),(15,'EZR','Ezra',10),
  (16,'NEH','Nehemiah',13),(17,'EST','Esther',10),(18,'JOB','Job',42),(19,'PSA','Psalms',150),(20,'PRO','Proverbs',31),
  (21,'ECC','Ecclesiastes',12),(22,'SNG','Song of Solomon',8),(23,'ISA','Isaiah',66),(24,'JER','Jeremiah',52),(25,'LAM','Lamentations',5),
  (26,'EZK','Ezekiel',48),(27,'DAN','Daniel',12),(28,'HOS','Hosea',14),(29,'JOL','Joel',3),(30,'AMO','Amos',9),
  (31,'OBA','Obadiah',1),(32,'JON','Jonah',4),(33,'MIC','Micah',7),(34,'NAM','Nahum',3),(35,'HAB','Habakkuk',3),
  (36,'ZEP','Zephaniah',3),(37,'HAG','Haggai',2),(38,'ZEC','Zechariah',14),(39,'MAL','Malachi',4),
  (40,'MAT','Matthew',28),(41,'MRK','Mark',16),(42,'LUK','Luke',24),(43,'JHN','John',21),(44,'ACT','Acts',28),
  (45,'ROM','Romans',16),(46,'1CO','1 Corinthians',16),(47,'2CO','2 Corinthians',13),(48,'GAL','Galatians',6),(49,'EPH','Ephesians',6),
  (50,'PHP','Philippians',4),(51,'COL','Colossians',4),(52,'1TH','1 Thessalonians',5),(53,'2TH','2 Thessalonians',3),(54,'1TI','1 Timothy',6),
  (55,'2TI','2 Timothy',4),(56,'TIT','Titus',3),(57,'PHM','Philemon',1),(58,'HEB','Hebrews',13),(59,'JAS','James',5),
  (60,'1PE','1 Peter',5),(61,'2PE','2 Peter',3),(62,'1JN','1 John',5),(63,'2JN','2 John',1),(64,'3JN','3 John',1),
  (65,'JUD','Jude',1),(66,'REV','Revelation',22);
revoke all on private.bible_books from public, anon, authenticated;

-- A reference must name a real book and one of its chapters. SECURITY DEFINER
-- only to read the private canon; it touches nothing else.
create function private.check_bible_ref()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.bible_books b where b.code = new.book_code and new.chapter between 1 and b.chapters) then
    raise exception 'not a Bible reference: % %', new.book_code, new.chapter using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_bible_ref() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Time zone: "today" depends on it, so it must be a real zone
-- ---------------------------------------------------------------------------
create function private.check_timezone()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'unknown time zone: %', new.timezone using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_timezone() from public, anon, authenticated;
create trigger profiles_check_timezone
  before insert or update of timezone on public.profiles
  for each row execute function private.check_timezone();

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------
create table public.study_entries (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  studied_on date not null,
  book_code  text not null,
  chapter    int  not null,
  verses     text check (verses ~ '^[0-9]{1,3}(-[0-9]{1,3})?(, ?[0-9]{1,3}(-[0-9]{1,3})?)*$' and length(verses) <= 40),
  minutes    int  check (minutes between 1 and 1440),
  notes      text check (length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index study_entries_owner_studied_on_idx on public.study_entries (owner_id, studied_on);

create table public.reading_plans (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, owner_id),
  unique (owner_id, name)
);

create table public.reading_plan_items (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  plan_id    uuid not null,
  position   int  not null check (position >= 1),
  book_code  text not null,
  chapter    int  not null,
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- owner_id first: a uniqueness check must never collide across owners, or
  -- the "duplicate key" error would confirm another owner's plan exists.
  unique (owner_id, plan_id, position),
  foreign key (plan_id, owner_id) references public.reading_plans (id, owner_id) on delete cascade
);

create table public.journal_entries (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  written_on date not null,
  body       text not null check (length(body) between 1 and 20000),
  tags       text[] not null default '{}' check (cardinality(tags) <= 20),
  search     tsvector generated always as (to_tsvector('english', body)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journal_entries_search_idx on public.journal_entries using gin (search);
create index journal_entries_tags_idx on public.journal_entries using gin (tags);
create index journal_entries_owner_written_on_idx on public.journal_entries (owner_id, written_on);

-- Secure, stamp and validate.
select private.secure_owned_table('public.study_entries');
select private.secure_owned_table('public.reading_plans');
select private.secure_owned_table('public.reading_plan_items');
select private.secure_owned_table('public.journal_entries');

create trigger study_entries_set_updated_at before update on public.study_entries
  for each row execute function private.set_updated_at();
create trigger reading_plans_set_updated_at before update on public.reading_plans
  for each row execute function private.set_updated_at();
create trigger reading_plan_items_set_updated_at before update on public.reading_plan_items
  for each row execute function private.set_updated_at();
create trigger journal_entries_set_updated_at before update on public.journal_entries
  for each row execute function private.set_updated_at();

create trigger study_entries_check_ref before insert or update of book_code, chapter on public.study_entries
  for each row execute function private.check_bible_ref();
create trigger reading_plan_items_check_ref before insert or update of book_code, chapter on public.reading_plan_items
  for each row execute function private.check_bible_ref();

-- ---------------------------------------------------------------------------
-- 4. study_streak: one row per owner (SPEC §9 #16)
-- ---------------------------------------------------------------------------
-- Gaps and islands over distinct study days up to the owner's today. The
-- current streak is the island ending today or yesterday (not having studied
-- yet today does not break it); otherwise 0.
create view public.study_streak with (security_invoker = true) as
with tz as (
  select p.owner_id, (now() at time zone p.timezone)::date as today from public.profiles p
),
days as (
  select distinct e.owner_id, e.studied_on
  from public.study_entries e join tz on tz.owner_id = e.owner_id
  where e.studied_on <= tz.today
),
islands as (
  select owner_id, max(studied_on) as end_on, count(*)::int as len
  from (
    select owner_id, studied_on,
           studied_on - (row_number() over (partition by owner_id order by studied_on))::int as grp
    from days
  ) d
  group by owner_id, grp
)
select
  tz.owner_id,
  tz.today,
  coalesce((select i.len from islands i where i.owner_id = tz.owner_id and i.end_on >= tz.today - 1), 0) as current_streak,
  coalesce((select max(i.len) from islands i where i.owner_id = tz.owner_id), 0)                          as longest_streak,
  (select max(d.studied_on) from days d where d.owner_id = tz.owner_id)                                   as last_studied_on
from tz;

-- ---------------------------------------------------------------------------
-- 5. reading_plan_progress: one row per plan (SPEC §9 #17)
-- ---------------------------------------------------------------------------
create view public.reading_plan_progress with (security_invoker = true) as
select
  p.id as plan_id, p.owner_id, p.name, p.archived_at,
  c.total, c.done,
  case when c.total > 0 then round(c.done * 100.0 / c.total, 2) else 0 end as pct,
  n.position as next_position, n.book_code as next_book, n.chapter as next_chapter
from public.reading_plans p
cross join lateral (
  select count(*)::int as total, count(i.done_at)::int as done
  from public.reading_plan_items i where i.plan_id = p.id and i.owner_id = p.owner_id
) c
left join lateral (
  select i.position, i.book_code, i.chapter
  from public.reading_plan_items i
  where i.plan_id = p.id and i.owner_id = p.owner_id and i.done_at is null
  order by i.position limit 1
) n on true;

-- Read-only, never anon.
revoke all on public.study_streak, public.reading_plan_progress from anon, authenticated, service_role;
grant select on public.study_streak, public.reading_plan_progress to authenticated, service_role;
