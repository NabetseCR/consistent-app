/**
 * The send-push Edge Function's own auth gate, against the real local stack.
 * It runs with the secret key (bypasses RLS), so it must enforce what the
 * tables' policies would: a signed-in user, with MFA verified (aal2).
 */
import type { Session } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { adminClient, enrollTotp, localStack, resetUser, signInAal1, type Stack } from './local-stack'

const EMAIL = 'push-owner@test.local'
let stack: Stack
let aal2: Session
let aal1: Session

async function callSendPush(bearer: string | null, apikey = stack.publishableKey) {
  const headers: Record<string, string> = { apikey, 'Content-Type': 'application/json' }
  if (bearer !== null) headers.Authorization = `Bearer ${bearer}`
  const res = await fetch(`${stack.url}/functions/v1/send-push`, { method: 'POST', headers, body: '{}' })
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown }
}

beforeAll(async () => {
  stack = localStack()
  await resetUser(adminClient(stack), EMAIL)
  const a = await signInAal1(stack, EMAIL)
  await enrollTotp(a.client)
  aal2 = (await a.client.auth.getSession()).data.session as Session
  aal1 = (await signInAal1(stack, EMAIL)).session
})

describe('send-push', () => {
  it('refuses a request with no session', async () => {
    expect((await callSendPush(null)).status).toBe(401)
  })

  it('refuses a forged token', async () => {
    const [h, p] = aal2.access_token.split('.')
    expect((await callSendPush(`${h}.${p}.forged-signature`)).status).toBe(401)
  })

  it('refuses an aal1 session (MFA skipped), like every table does', async () => {
    expect(await callSendPush(aal1.access_token)).toEqual({ status: 403, body: { error: 'mfa_required' } })
  })

  it('sends a test reminder to the owner’s devices (none yet)', async () => {
    expect(await callSendPush(aal2.access_token)).toEqual({ status: 200, body: { sent: 0, removed: 0, failed: 0 } })
  })
})

describe('send-push, cron mode (pg_cron → pg_net, secret key on apikey)', () => {
  it('sends what is due when called with the project secret key', async () => {
    expect(await callSendPush(null, stack.secretKey)).toEqual({ status: 200, body: { reminders: 0, sent: 0, removed: 0, failed: 0 } })
  })

  it('refuses a made-up secret key', async () => {
    expect((await callSendPush(null, `${stack.secretKey}x`)).status).toBe(401)
  })

  it('never treats a user session as the cron caller', async () => {
    // A signed-in owner gets only their own test push, never everyone's due reminders.
    expect(await callSendPush(aal2.access_token)).toEqual({ status: 200, body: { sent: 0, removed: 0, failed: 0 } })
  })
})
