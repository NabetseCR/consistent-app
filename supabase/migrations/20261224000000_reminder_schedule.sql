-- =============================================================================
-- Step 7: push reminders, part 3. Send them on time.
--
-- Every minute, pg_cron runs private.invoke_send_reminders(), which POSTs to
-- the send-push Edge Function with a project secret key (apikey header: the
-- new keys are not JWTs). The function then claims and sends what is due
-- (public.claim_due_reminders).
--
-- The URL and key live in Vault, set by hand once per project
-- (docs/runbooks/push.md): never in a migration or the repo. Until both
-- exist the job does nothing, so local stacks and CI never call out.
-- =============================================================================

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create function private.invoke_send_reminders()
returns bigint
language plpgsql
security invoker -- runs as postgres (the cron job owner), which can read Vault
set search_path = ''
as $$
declare
  project_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  secret_key  text := (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_secret_key');
begin
  if project_url is null or secret_key is null then
    return null; -- not configured in this project
  end if;
  return net.http_post(
    url := project_url || '/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', secret_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function private.invoke_send_reminders() from public, anon, authenticated, service_role;

select cron.schedule('send-due-reminders', '* * * * *', 'select private.invoke_send_reminders()');
