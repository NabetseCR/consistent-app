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

-- Access pattern: every table is EITHER owner-secured (secure_owned_table:
-- can_access(owner_id) + NOT NULL owner_id) OR book-secured
-- (secure_book_table: can_access_book(book_id) + NOT NULL book_id).
-- Exactly ONE permissive policy per table, and it must be one of the two.
-- A single extra permissive policy like USING (true) would be OR-ed in and
-- silently open the table.
select is_empty($$
  select t.tablename from pg_tables t
  where t.schemaname = 'public'
    and (select count(*) from pg_policies p
         where p.schemaname = t.schemaname and p.tablename = t.tablename
           and p.permissive = 'PERMISSIVE') <> 1
$$, 'every public table has exactly one permissive (access) policy');

select is_empty($$
  select tablename || '.' || policyname from pg_policies
  where schemaname = 'public' and permissive = 'PERMISSIVE'
    and not (cmd = 'ALL' and (
          (qual = 'private.can_access(owner_id)' and with_check = 'private.can_access(owner_id)')
       or (qual = 'private.can_access_book(book_id)' and with_check = 'private.can_access_book(book_id)')))
$$, 'the access policy is can_access(owner_id) or can_access_book(book_id), nothing else');

select is_empty($$
  select p.tablename from pg_policies p
  where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
    and not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = p.tablename
        and c.data_type = 'uuid' and c.is_nullable = 'NO'
        and c.column_name = case p.qual
              when 'private.can_access(owner_id)' then 'owner_id'
              when 'private.can_access_book(book_id)' then 'book_id' end
    )
$$, 'the column the access policy checks (owner_id or book_id) is a NOT NULL uuid');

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
