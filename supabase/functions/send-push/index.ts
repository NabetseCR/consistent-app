// send-push: sends a Web Push to every device the signed-in owner turned
// reminders on for. Step 7 part 1: the test reminder; scheduled dose and
// appointment reminders reuse deliver() from a cron caller later.
//
// verify_jwt is off (config.jsonc): the platform check does not understand the
// new API keys, so this function verifies the caller itself with auth.getUser,
// then requires aal2 exactly like every table's restrictive policy.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import webpush from 'npm:web-push@3.6.7'
import { authorize, deliver, testReminder, type PushDeps } from '../_shared/push-core.ts'

const cors = {
  'Access-Control-Allow-Origin': '*', // a bearer token, never cookies: no ambient credentials to abuse
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const env = (name: string) => Deno.env.get(name) ?? ''
const secretKey = () => (JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>).default ?? env('SUPABASE_SERVICE_ROLE_KEY')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
  const admin = createClient(env('SUPABASE_URL'), secretKey(), { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: user } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } }
  if (!user.user) return json({ error: 'unauthorized' }, 401)
  const who = authorize(jwt, user.user.id)
  if (!who.ok) return json({ error: who.error }, who.status)

  const deps: PushDeps = {
    async subscriptions(ownerId) {
      const { data, error } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('owner_id', ownerId)
      if (error) throw error
      return data
    },
    async send(s, payload) {
      // Keys are read only when there is a device to send to.
      webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))
      try {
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
    return json(await deliver(deps, who.ownerId, testReminder))
  } catch {
    return json({ error: 'send_failed' }, 500) // no details: they could hold personal data
  }
})
