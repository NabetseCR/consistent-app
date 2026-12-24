-- LOCAL ONLY. `supabase db reset` loads this; `supabase db push` (CI → dev/prod) does not.
-- Allowlists the throwaway users that tests/integration attacks and tests/e2e signs in as.
-- The real owner's email is added to prod by hand (docs/runbooks/allowlist.md),
-- never committed here.
insert into private.allowed_emails (email) values
  ('attacker-a@test.local'),
  ('victim-b@test.local'),
  ('push-owner@test.local'),
  ('e2e-owner-0@test.local'),
  ('e2e-owner-1@test.local'),
  ('e2e-owner-2@test.local'),
  ('e2e-owner-3@test.local')
on conflict do nothing;
