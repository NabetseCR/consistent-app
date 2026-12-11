# Supabase: database rules

## The one rule for every new table

Every user-owned table follows this pattern. CI enforces it (`tests/database/001_rls_catalog.test.sql`), so a table that skips it fails the build.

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

## Never

- Add a second permissive policy (it is OR-ed in and widens access). The catalog guard rejects it.
- Create a `security definer` function in `public`. It's callable over `/rpc` and bypasses RLS. Put such functions in `private`.
- Create a view without `with (security_invoker = true)`.
- Put real personal data or real emails in `seed.sql`. It is local-only test data.

## Family later (SPEC §5)

Add `household_id` to rows and change only the body of `private.can_access(row_owner)` to also allow rows of my household. No policy is rewritten.

## Commands

| What | Command |
|---|---|
| Start local stack (Docker) | `pnpm db:start` |
| Re-apply migrations and seed | `pnpm db:reset` |
| RLS and signup-gate tests | `pnpm test:db` |
| API attack tests | `pnpm test:integration` |
| Security linter | `pnpm db:lint` |
