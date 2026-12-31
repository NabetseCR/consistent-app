// The Deno side of push, shared by every function that notifies: the service
// client, and PushDeps over it. Not unit tested; the logic is in push-core.ts.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0'
import webpush from 'npm:web-push@3.6.7'
import type { PushDeps } from './push-core.ts'

export const env = (name: string) => Deno.env.get(name) ?? ''
const namedKeys = () => JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>
// Local CLI stacks expose a single SUPABASE_SECRET_KEY instead.
export const allSecretKeys = () => [...Object.values(namedKeys()), env('SUPABASE_SECRET_KEY')]

export const adminClient = () =>
  createClient(env('SUPABASE_URL'), namedKeys().default ?? env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })

export function pushDeps(admin: SupabaseClient): PushDeps {
  return {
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
}
