// send-push: Web Push to the owner's devices. Two callers:
//   - the signed-in owner (Reminders card): a generic test reminder;
//   - pg_cron every minute (via pg_net, a project secret key on apikey): the
//     dose and appointment reminders public.claim_due_reminders() returns.
//
// verify_jwt is off (config.jsonc): the platform check does not understand the
// new API keys, so this function verifies the caller itself with auth.getUser,
// then requires aal2 exactly like every table's restrictive policy.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import webpush from 'npm:web-push@3.6.7'
import { authorize, deliver, deliverDue, isSecretKey, testReminder, type DueReminder, type PushDeps } from '../_shared/push-core.ts'

const cors = {
  'Access-Control-Allow-Origin': '*', // a bearer token, never cookies: no ambient credentials to abuse
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const env = (name: string) => Deno.env.get(name) ?? ''
const secretKeys = () => Object.values(JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>)
// Local CLI stacks expose a single SUPABASE_SECRET_KEY instead.
const allSecretKeys = () => [...secretKeys(), env('SUPABASE_SECRET_KEY')]
const secretKey = () => (JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>).default ?? env('SUPABASE_SECRET_KEY')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const admin = createClient(env('SUPABASE_URL'), secretKey(), { auth: { persistSession: false, autoRefreshToken: false } })
  const deps: PushDeps = {
    async subscriptions(ownerId) {
      const { data, error } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('owner_id', ownerId)
      if (error) throw error
      return data
    },
    async send(s, payload) {
      try {
        // Inside the try: missing VAPID secrets fail this device, not the whole
        // batch of already-claimed reminders.
        webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), {
          TTL: 60 * 60,
          urgency: 'high',
        })
        return { ok: true }
      } catch (e) {
        const status = typeof e === 'object' && e && 'statusCode' in e ? Number(e.statusCode) : 0
        return { ok: false, status }
      }
    },
    async remove(ids) {
      await admin.from('push_subscriptions').delete().in('id', ids)
    },
  }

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
