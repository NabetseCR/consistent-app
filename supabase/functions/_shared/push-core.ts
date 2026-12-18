// Pure push logic, shared by the Edge Function (Deno) and unit tests (Vitest).
// No Deno, Node or network APIs here: those come in through PushDeps.

export type Subscription = { id: string; endpoint: string; p256dh: string; auth: string }

/**
 * What the service worker shows. Generic by design (owner's choice): no
 * medication names or providers, because it appears on the lock screen.
 */
export type PushPayload = { title: string; body: string; url: string; tag: string }

export type SendResult = { ok: true } | { ok: false; status: number }

export type PushDeps = {
  subscriptions(ownerId: string): Promise<Subscription[]>
  send(subscription: Subscription, payload: PushPayload): Promise<SendResult>
  remove(subscriptionIds: string[]): Promise<void>
}

export const testReminder: PushPayload = { title: 'ConsistentApp', body: 'Reminders are on for this device.', url: '/', tag: 'test' }

type Authorized = { ok: true; ownerId: string } | { ok: false; status: 401 | 403; error: 'unauthorized' | 'mfa_required' }

function claimsOf(jwt: string): Record<string, unknown> | null {
  const part = jwt.split('.')[1]
  if (!part) return null
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'))
    const claims: unknown = JSON.parse(json)
    return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * `verifiedUserId` comes from auth.getUser(jwt), which checks the signature and
 * expiry server-side; this only reads the claims of that same token. Like every
 * table's restrictive policy, an aal1 session (password only) is refused.
 */
export function authorize(jwt: string, verifiedUserId: string): Authorized {
  const claims = claimsOf(jwt)
  if (!claims || claims.sub !== verifiedUserId) return { ok: false, status: 401, error: 'unauthorized' }
  if (claims.aal !== 'aal2') return { ok: false, status: 403, error: 'mfa_required' }
  return { ok: true, ownerId: verifiedUserId }
}

/** 404 and 410 mean the device unsubscribed or the app was removed: forget it. */
const isGone = (status: number) => status === 404 || status === 410

export async function deliver(deps: PushDeps, ownerId: string, payload: PushPayload) {
  const subs = await deps.subscriptions(ownerId)
  const results = await Promise.all(subs.map(async (s) => ({ s, result: await deps.send(s, payload) })))
  const gone = results.filter((r) => !r.result.ok && isGone(r.result.status)).map((r) => r.s.id)
  if (gone.length > 0) await deps.remove(gone)
  const sent = results.filter((r) => r.result.ok).length
  return { sent, removed: gone.length, failed: results.length - sent - gone.length }
}

/** A row of public.claim_due_reminders(): already claimed, so send it now or never. */
export type DueReminder = PushPayload & { owner_id: string; kind: 'dose' | 'appointment' | 'recurring' }

/** Constant-time string comparison, so a wrong key reveals nothing through timing. */
function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

/** The cron caller (pg_cron → pg_net) proves itself with one of the project's secret keys. */
export function isSecretKey(apikey: string | null, secretKeys: string[]) {
  if (!apikey) return false
  return secretKeys.filter((k) => k.length > 0).some((k) => safeEqual(apikey, k))
}

export async function deliverDue(deps: PushDeps, due: DueReminder[]) {
  const total = { reminders: due.length, sent: 0, removed: 0, failed: 0 }
  for (const { owner_id, title, body, url, tag } of due) {
    const r = await deliver(deps, owner_id, { title, body, url, tag })
    total.sent += r.sent
    total.removed += r.removed
    total.failed += r.failed
  }
  return total
}
