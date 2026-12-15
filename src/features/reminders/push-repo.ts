import type { SupabaseClient } from '@supabase/supabase-js'
import type { DeviceSubscription } from './push-device'

export type PushRepo = {
  save(subscription: DeviceSubscription): Promise<void>
  remove(endpoint: string): Promise<void>
  /** Asks the send-push Edge Function to push a generic test reminder to every device. */
  sendTest(): Promise<{ sent: number }>
}

export function createPushRepo(supabase: SupabaseClient): PushRepo {
  return {
    async save(s) {
      const userAgent = navigator.userAgent.slice(0, 300)
      const { error } = await supabase
        .from('push_subscriptions')
        .upsert({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, user_agent: userAgent }, { onConflict: 'owner_id,endpoint' })
      if (error) throw error
    },
    async remove(endpoint) {
      const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint)
      if (error) throw error
    },
    async sendTest() {
      const { data, error } = await supabase.functions.invoke<{ sent: number }>('send-push', { body: {} })
      if (error || !data) throw error ?? new Error('no response')
      return { sent: data.sent }
    },
  }
}
