-- GUARD TEST, DO NOT MERGE.
-- A table created without private.secure_owned_table(): no RLS, no aal2
-- policy, no owner_id. CI's catalog test (001_rls_catalog) must reject it.
create table public.guard_test_leaky (
  id bigint generated always as identity primary key,
  note text
);
grant select, insert on public.guard_test_leaky to authenticated;
