-- BEHAVIORAL TEST: the reminder schedule. pg_cron calls
-- private.invoke_send_reminders() every minute; it POSTs to send-push with the
-- secret key from Vault, and does nothing until both Vault secrets exist.
begin;
select plan(7);

select is((select schedule || ' ' || command from cron.job where jobname = 'send-due-reminders'),
  '* * * * * select private.invoke_send_reminders()', 'scheduled every minute');

select is(private.invoke_send_reminders(), null::bigint, 'no Vault secrets yet: nothing is sent');
select is((select count(*)::int from net.http_request_queue), 0, 'and no request is queued');

select vault.create_secret('https://ref.supabase.co', 'project_url');
select vault.create_secret('test-only-key', 'reminders_secret_key');
select isnt(private.invoke_send_reminders(), null::bigint, 'with both secrets, a request is queued');
select is((select url || ' ' || (headers ->> 'apikey') from net.http_request_queue order by id desc limit 1),
  'https://ref.supabase.co/functions/v1/send-push test-only-key',
  'POST to send-push with the secret key on the apikey header (new keys are not JWTs)');

select ok(not has_function_privilege('authenticated', 'private.invoke_send_reminders()', 'execute')
  and not has_function_privilege('anon', 'private.invoke_send_reminders()', 'execute'),
  'no API role can trigger it');
select ok(not has_function_privilege('service_role', 'private.invoke_send_reminders()', 'execute'),
  'not even the service role: only cron (postgres) runs it');

select * from finish();
rollback;
