-- LOCAL ONLY. `supabase db reset` loads this; `supabase db push` (CI → dev/prod) does not.
-- Allowlists the throwaway users that tests/integration creates and attacks.
-- The real owner's email is added to prod by hand (docs/runbooks/allowlist.md),
-- never committed here.
insert into private.allowed_emails (email) values
  ('attacker-a@test.local'),
  ('victim-b@test.local')
on conflict do nothing;
