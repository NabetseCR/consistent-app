-- =============================================================================
-- STEP 1: SECURITY BASE
--   * private schema (NOT exposed by the Data API) for helpers and the allowlist
--   * signup gate: BEFORE INSERT trigger on auth.users (decision D1)
--   * the two RLS gates every table gets (decision D2):
--       1. RESTRICTIVE: session must be MFA-verified (aal2)
--       2. PERMISSIVE:  private.can_access(owner_id): "rows I'm allowed to see"
--   * private.secure_owned_table(): applies that pattern to a table in one call
--   * public.profiles: the first owned table
-- Every future table MUST go through private.secure_owned_table(); the pgTAP
-- catalog guard (supabase/tests/database/001_rls_catalog.test.sql) fails CI otherwise.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. Close the doors by default
-- ---------------------------------------------------------------------------
-- Supabase grants anon/authenticated access to new public objects by default.
-- Revoke it so a table is unreachable until a migration grants it explicitly.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 1. private schema
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
-- authenticated needs USAGE only to evaluate the policy helpers below.
-- The schema is not in the API's exposed schemas, so nothing here is reachable over HTTP.
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Policy helpers
-- ---------------------------------------------------------------------------
-- Gate 1: MFA. Exact match on the JWT's aal claim; anything else is false.
create function private.is_mfa_verified()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
$$;

-- Gate 2: ownership. v1: "it's mine". Family later: change ONLY this body to
-- also allow rows owned by members of my household. No policy is rewritten.
-- `(select auth.uid())` is evaluated once per statement, not once per row.
create function private.can_access(row_owner uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select row_owner is not null and row_owner = (select auth.uid())
$$;

revoke all on function private.is_mfa_verified() from public, anon;
revoke all on function private.can_access(uuid) from public, anon;
grant execute on function private.is_mfa_verified() to authenticated;
grant execute on function private.can_access(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The table-securing helper (migrations only; not callable by API roles)
-- ---------------------------------------------------------------------------
create function private.secure_owned_table(target regclass)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  tbl text := (select c.relname from pg_class c where c.oid = target);
begin
  -- ENABLE (not FORCE): the table owner (migrations, security-definer triggers)
  -- must still be able to write, e.g. to create a profile at signup.
  execute format('alter table %s enable row level security', target);

  execute format(
    'create policy %I on %s as restrictive for all to authenticated
       using (private.is_mfa_verified()) with check (private.is_mfa_verified())',
    tbl || '_require_aal2', target);

  execute format(
    'create policy %I on %s as permissive for all to authenticated
       using (private.can_access(owner_id)) with check (private.can_access(owner_id))',
    tbl || '_owner_access', target);

  execute format('create index if not exists %I on %s (owner_id)', tbl || '_owner_id_idx', target);

  -- Explicit grants, identical in every environment (local has auto-expose off,
  -- cloud has it on; never rely on either):
  --   anon          → nothing
  --   authenticated → DML, filtered by the two policies above
  --   service_role  → DML, bypasses RLS. Secret key only: Edge Functions (push
  --                   reminders, step 7) and the MFA recovery runbook. Never in the browser.
  execute format('revoke all on %s from anon, authenticated, service_role', target);
  execute format('grant select, insert, update, delete on %s to authenticated', target);
  execute format('grant select, insert, update, delete on %s to service_role', target);
end;
$$;
revoke all on function private.secure_owned_table(regclass) from public, anon, authenticated;

-- updated_at maintenance, reusable by every table.
create function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Signup gate (decision D1)
-- ---------------------------------------------------------------------------
create table private.allowed_emails (
  email      text primary key check (email = lower(email) and email like '%_@_%'),
  added_at   timestamptz not null default now()
);
revoke all on private.allowed_emails from public, anon, authenticated;
-- RLS with no policies: even if a grant slipped in later, API roles see nothing.
alter table private.allowed_emails enable row level security;

create function private.enforce_signup_allowlist()
returns trigger
language plpgsql
security definer -- must read the allowlist regardless of who inserts the user
set search_path = ''
as $$
begin
  if new.email is null
     or not exists (select 1 from private.allowed_emails a where a.email = lower(new.email)) then
    -- Generic message: don't reveal whether an address is close to an allowed one.
    raise exception 'signup not allowed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_signup_allowlist() from public, anon, authenticated;

create trigger enforce_signup_allowlist
  before insert on auth.users
  for each row execute function private.enforce_signup_allowlist();

-- ---------------------------------------------------------------------------
-- 5. profiles: one row per user, created by trigger
-- ---------------------------------------------------------------------------
-- Data minimization: no name, avatar or email copied from Google.
create table public.profiles (
  owner_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  home_currency text not null default 'USD' check (home_currency ~ '^[A-Z]{3}$'),
  timezone      text not null default 'UTC' check (length(timezone) between 1 and 64),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.profiles is 'Per-user settings. Other owned tables reference profiles(owner_id).';

select private.secure_owned_table('public.profiles');

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create function private.create_profile_for_new_user()
returns trigger
language plpgsql
security definer -- runs inside Auth's insert, before any user JWT exists
set search_path = ''
as $$
begin
  insert into public.profiles (owner_id) values (new.id);
  return new;
end;
$$;
revoke all on function private.create_profile_for_new_user() from public, anon, authenticated;

create trigger create_profile_for_new_user
  after insert on auth.users
  for each row execute function private.create_profile_for_new_user();
