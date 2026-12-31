/**
 * The bank-email Edge Function's gate and the RPC behind it, against the real
 * local stack. No BANK_INBOX_SECRET is set there, so the function must stay
 * closed. What an email becomes is covered by bank-core.test.ts and pgTAP 030.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { adminClient, anonClient, enrollTotp, localStack, resetUser, signInAal1, type Stack } from './local-stack'

const EMAIL = 'push-owner@test.local'
let stack: Stack
let ownerId: string

async function callBankEmail(headers: Record<string, string>) {
  const res = await fetch(`${stack.url}/functions/v1/bank-email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}',
  })
  return res.status
}
const email = (id: string) => ({
  p_owner_email: EMAIL, p_message_id: id, p_received_at: '2030-03-03T12:00:00Z', p_sender: 'alerts@bank.test', p_subject: 'Aviso',
  p_status: 'read', p_kind: 'expense', p_amount: '10.50', p_currency: 'USD', p_merchant: 'TIENDA EJEMPLO', p_occurred_on: '2030-03-03',
  p_card_last4: '1111', p_action_url: null, p_auto: true,
})

beforeAll(async () => {
  stack = localStack()
  ownerId = await resetUser(adminClient(stack), EMAIL)
})

describe('bank-email', () => {
  it('refuses a caller without the mailbox secret', async () => {
    expect(await callBankEmail({})).toBe(401)
    expect(await callBankEmail({ Authorization: 'Bearer ' })).toBe(401)
    expect(await callBankEmail({ Authorization: 'Bearer guess' })).toBe(401)
  })
  it('refuses even the project’s own keys: only the mailbox secret opens it', async () => {
    expect(await callBankEmail({ Authorization: `Bearer ${stack.publishableKey}`, apikey: stack.publishableKey })).toBe(401)
    expect(await callBankEmail({ Authorization: `Bearer ${stack.secretKey}`, apikey: stack.secretKey })).toBe(401)
  })
})

describe('record_bank_email', () => {
  it('records once for the service role, and names the owner to notify', async () => {
    const admin = adminClient(stack)
    const first = await admin.rpc('record_bank_email', email('integration-1'))
    expect(first.error).toBeNull()
    expect(first.data).toEqual([{ result: expect.stringMatching(/^(unsorted|waiting)$/), owner_id: ownerId }])
    expect((await admin.rpc('record_bank_email', email('integration-1'))).data).toEqual([{ result: 'duplicate', owner_id: ownerId }])
  })
  it('refuses the public and a fully signed-in owner', async () => {
    expect((await anonClient(stack).rpc('record_bank_email', email('integration-2'))).error?.code).toBe('42501')
    const { client } = await signInAal1(stack, EMAIL)
    await enrollTotp(client)
    expect((await client.rpc('record_bank_email', email('integration-2'))).error?.code).toBe('42501')
  })
})
