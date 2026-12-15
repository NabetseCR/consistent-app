-- =============================================================================
-- Step 7: push reminders, part 1. Where to send them.
--
-- One row per device the owner turned reminders on for: the Web Push endpoint
-- and its two public keys. The Edge Function (service role) reads these rows to
-- send, and deletes the ones the push service reports as gone (404/410).
-- Nothing here is a secret: a subscription can only receive pushes signed with
-- the VAPID private key, which lives in Edge Function secrets, never here.
-- =============================================================================

create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references public.profiles (owner_id) on delete cascade,
  -- Push services are https only; anything else would be a request to an
  -- arbitrary host from the sender.
  endpoint     text not null check (endpoint ~ '^https://[^\s]+$' and length(endpoint) <= 1000),
  p256dh       text not null check (length(p256dh) between 1 and 200),
  auth         text not null check (length(auth) between 1 and 100),
  user_agent   text check (length(user_agent) <= 300),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (owner_id, endpoint)
);

create trigger push_subscriptions_set_updated_at
  before update on public.push_subscriptions
  for each row execute function private.set_updated_at();

select private.secure_owned_table('public.push_subscriptions');
