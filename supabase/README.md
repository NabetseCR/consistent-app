# Supabase: database rules

## The one rule for every new table

Every table uses exactly one of two patterns. CI enforces it (`tests/database/001_rls_catalog.test.sql`), so a table that skips both fails the build.

| Pattern | Use for | Helper | Access check |
|---|---|---|---|
| Owner-secured | Per-person data (profile, health, gospel, trips) | `private.secure_owned_table()` | `can_access(owner_id)` |
| Book-secured | All finance data | `private.secure_book_table()` | `can_access_book(book_id)` |

### Owner-secured

```sql
create table public.expenses (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  -- ...columns...
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- RLS on, the aal2 (MFA) restrictive policy, the can_access owner policy,
-- the owner_id index, and explicit grants (anon: none). One call.
select private.secure_owned_table('public.expenses');

create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function private.set_updated_at();
```

Then copy `tests/database/002_profiles_rls.test.sql` into a new test for the table: user A can't read, update, delete or insert-as user B, and aal1 sees nothing.

### Book-secured (finances)

A **book** owns finance data. Each user gets one personal book at signup (`public.books`, in their home currency). Access follows the book, never the row's creator, so a shared household book later needs no finance table changes.

```sql
create table public.accounts (
  id      uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books (id) on delete cascade,
  -- ...columns...
  unique (id, book_id)  -- lets children use composite FKs (see below)
);
select private.secure_book_table('public.accounts');
```

- **Foreign keys bypass RLS.** A child that points at a parent in the same book uses a composite FK, `foreign key (account_id, book_id) references public.accounts (id, book_id)`, so a row can never link to another book's data.
- Copy `tests/database/004_books_rls.test.sql` for the behavioral test.

## Never

- Add a second permissive policy (it is OR-ed in and widens access). The catalog guard rejects it.
- Create a `security definer` function in `public`. It's callable over `/rpc` and bypasses RLS. Put such functions in `private`.
- Create a view without `with (security_invoker = true)`.
- Put real personal data or real emails in `seed.sql`. It is local-only test data.

## Family later (SPEC §5)

- **Finance:** add a `household` book plus `book_members`, and change only the body of `private.can_access_book()`.
- **Per-person data:** change only the body of `private.can_access(row_owner)` if some of it should be shared.

No policy is rewritten.

## Commands

| What | Command |
|---|---|
| Start local stack (Docker) | `pnpm db:start` |
| Re-apply migrations and seed | `pnpm db:reset` |
| RLS and signup-gate tests | `pnpm test:db` |
| API attack tests | `pnpm test:integration` |
| Security linter | `pnpm db:lint` |
