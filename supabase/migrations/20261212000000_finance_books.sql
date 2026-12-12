-- FINANCES F1: books own finance data
--
-- A book is the unit of ownership for every finance table. v1 gives each user
-- one personal book, created at signup. Family later adds a `household` book
-- plus a book_members table, and only private.can_access_book() changes. No
-- finance table or policy is rewritten.
--
-- Two table patterns now exist (the RLS catalog test accepts exactly these):
--   owner-secured: private.secure_owned_table() → can_access(owner_id)
--   book-secured:  private.secure_book_table()  → can_access_book(book_id)

-- ---------------------------------------------------------------------------
-- 1. books (owner-secured: a book belongs to the user who created it)
-- ---------------------------------------------------------------------------
create table public.books (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  kind          text not null default 'personal' check (kind in ('personal', 'household')),
  name          text not null default 'Personal' check (length(name) between 1 and 80),
  base_currency text not null default 'USD' check (base_currency ~ '^[A-Z]{3}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.books is
  'Unit of ownership for finance data. Finance tables reference books(id) and are secured with private.secure_book_table().';

-- One personal book per user.
create unique index books_one_personal_per_owner on public.books (owner_id) where kind = 'personal';

select private.secure_owned_table('public.books');

create trigger books_set_updated_at
  before update on public.books
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Access helper for book-owned rows
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER so it can read books without re-entering books' own RLS.
-- It only answers "may the current user use this book?", never returns data.
-- The aal2 gate is still enforced by each table's RESTRICTIVE policy.
-- Family later: add `or exists (select 1 from public.book_members ...)`.
create function private.can_access_book(target_book uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_book is not null and exists (
    select 1 from public.books b
    where b.id = target_book and b.owner_id = (select auth.uid())
  )
$$;
revoke all on function private.can_access_book(uuid) from public, anon;
grant execute on function private.can_access_book(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The book-table securing helper (migrations only; not callable by API roles)
-- ---------------------------------------------------------------------------
-- Same shape as private.secure_owned_table(), keyed on book_id.
create function private.secure_book_table(target regclass)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  tbl text := (select c.relname from pg_class c where c.oid = target);
begin
  execute format('alter table %s enable row level security', target);

  execute format(
    'create policy %I on %s as restrictive for all to authenticated
       using (private.is_mfa_verified()) with check (private.is_mfa_verified())',
    tbl || '_require_aal2', target);

  execute format(
    'create policy %I on %s as permissive for all to authenticated
       using (private.can_access_book(book_id)) with check (private.can_access_book(book_id))',
    tbl || '_book_access', target);

  execute format('create index if not exists %I on %s (book_id)', tbl || '_book_id_idx', target);

  execute format('revoke all on %s from anon, authenticated, service_role', target);
  execute format('grant select, insert, update, delete on %s to authenticated', target);
  execute format('grant select, insert, update, delete on %s to service_role', target);
end;
$$;
revoke all on function private.secure_book_table(regclass) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Every profile gets a personal book in its home currency
-- ---------------------------------------------------------------------------
-- A separate trigger on profiles keeps the step 1 signup functions untouched.
create function private.create_personal_book()
returns trigger
language plpgsql
security definer -- runs inside the signup transaction, before any user JWT exists
set search_path = ''
as $$
begin
  insert into public.books (owner_id, kind, name, base_currency)
  values (new.owner_id, 'personal', 'Personal', new.home_currency);
  return new;
end;
$$;
revoke all on function private.create_personal_book() from public, anon, authenticated;

create trigger create_personal_book
  after insert on public.profiles
  for each row execute function private.create_personal_book();

-- Backfill: users who signed up before this migration.
insert into public.books (owner_id, kind, name, base_currency)
select p.owner_id, 'personal', 'Personal', p.home_currency
from public.profiles p
where not exists (
  select 1 from public.books b where b.owner_id = p.owner_id and b.kind = 'personal'
);
