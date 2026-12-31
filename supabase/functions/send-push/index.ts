// send-push: Web Push to the owner's devices. Two callers:
//   - the signed-in owner (Reminders card): a generic test reminder;
//   - pg_cron every minute (via pg_net, a project secret key on apikey): the
//     dose and appointment reminders public.claim_due_reminders() returns.
//
// verify_jwt is off (config.jsonc): the platform check does not understand the
// new API keys, so this function verifies the caller itself with auth.getUser,
// then requires aal2 exactly like every table's restrictive policy.
import { authorize, deliver, deliverDue, isSecretKey, testReminder, type DueReminder } from '../_shared/push-core.ts'
import { adminClient, allSecretKeys, pushDeps } from '../_shared/push-sender.ts'

const cors = {
  'Access-Control-Allow-Origin': '*', // a bearer token, never cookies: no ambient credentials to abuse
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const admin = adminClient()
  const deps = pushDeps(admin)

  try {
    if (isSecretKey(req.headers.get('apikey'), allSecretKeys())) {
      const { data, error } = await admin.rpc('claim_due_reminders')
      if (error) throw error
      return json(await deliverDue(deps, (data ?? []) as DueReminder[]))
    }

    const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
    const { data: user } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } }
    if (!user.user) return json({ error: 'unauthorized' }, 401)
    const who = authorize(jwt, user.user.id)
    if (!who.ok) return json({ error: who.error }, who.status)
    return json(await deliver(deps, who.ownerId, testReminder))
  } catch {
    return json({ error: 'send_failed' }, 500) // no details: they could hold personal data
  }
})
