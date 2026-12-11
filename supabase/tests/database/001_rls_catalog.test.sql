-- RLS CATALOG GUARD
-- Inspects the system catalog so EVERY table in the exposed schema is checked,
-- including tables added in future steps that nobody wrote a test for.
-- A table that skips the security pattern fails CI here.
begin;
select plan(11);

-- Sanity: the guard is not vacuous.
select ok(
  (select count(*) from pg_tables where schemaname = 'public') > 0,
  'public schema has at least one table to guard'
);

select is_empty($$
  select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
$$, 'every public table has Row Level Security enabled');

select is_empty($$
  select t.tablename from pg_tables t
  where t.schemaname = 'public'
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = t.schemaname and p.tablename = t.tablename
        and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL'
        and p.roles = '{authenticated}'
        and p.qual = 'private.is_mfa_verified()'
        and p.with_check = 'private.is_mfa_verified()'
    )
$$, 'every public table has the RESTRICTIVE aal2 (MFA) policy for all commands');

select is_empty($$
  select t.tablename from pg_tables t
  where t.schemaname = 'public'
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = t.schemaname and p.tablename = t.tablename
        and p.permissive = 'PERMISSIVE' and p.cmd = 'ALL'
        and p.qual = 'private.can_access(owner_id)'
        and p.with_check = 'private.can_access(owner_id)'
    )
$$, 'every public table has the owner policy built on private.can_access(owner_id)');

-- A single extra permissive policy like USING (true) would be OR-ed in and
-- silently open the table. Only the can_access policy may be permissive.
select is_empty($$
  select tablename || '.' || policyname from pg_policies
  where schemaname = 'public' and permissive = 'PERMISSIVE'
    and (qual is distinct from 'private.can_access(owner_id)'
         or with_check is distinct from 'private.can_access(owner_id)')
$$, 'no other permissive policy can widen access');

select is_empty($$
  select t.tablename from pg_tables t
  where t.schemaname = 'public'
    and not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = t.tablename
        and c.column_name = 'owner_id' and c.data_type = 'uuid' and c.is_nullable = 'NO'
    )
$$, 'every public table has a NOT NULL uuid owner_id');

select is_empty($$
  select table_name || ':' || privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'
$$, 'anon has no privileges on any public table');

-- Views run with their owner's rights by default, bypassing RLS.
select is_empty($$
  select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('v', 'm')
    and not coalesce('security_invoker=true' = any (c.reloptions), false)
$$, 'every public view is security_invoker (no RLS bypass through views)');

-- SECURITY DEFINER functions in an exposed schema are callable over the API
-- (/rpc) and bypass RLS.
select is_empty($$
  select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
$$, 'no SECURITY DEFINER functions in the exposed public schema');

select ok(
  not has_schema_privilege('anon', 'private', 'usage'),
  'anon cannot use the private schema'
);

select ok(
  not exists (
    select 1 from pg_namespace n
    where n.nspname = 'private' and has_table_privilege('authenticated', 'private.allowed_emails', 'select')
  ),
  'authenticated cannot read the email allowlist'
);

select * from finish();
rollback;
