/**
 * AUTH ATTACK SUITE: runs against the real local API (Auth + PostgREST).
 *
 * Why here and not in pgTAP? Postgres never sees the raw JWT: PostgREST verifies
 * the signature and expiry, then hands Postgres the claims. So "expired token",
 * "tampered token" and "alg:none" can ONLY be tested at the API layer.
 */
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { SignJWT, decodeJwt } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  adminClient,
  anonClient,
  enrollTotp,
  localStack,
  resetUser,
  restSelectProfiles,
  signInAal1,
  type Stack,
} from './local-stack'

const A_EMAIL = 'attacker-a@test.local'
const B_EMAIL = 'victim-b@test.local'

let stack: Stack
let aId: string
let bId: string
let aAal2: SupabaseClient
let aAal2Session: Session
let aAal1: SupabaseClient
let aAal1Session: Session

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = () => Math.floor(Date.now() / 1000)

async function signWithLocalSecret(claims: Record<string, unknown>, exp: number) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(now() - 120)
    .setExpirationTime(exp)
    .sign(new TextEncoder().encode(stack.jwtSecret))
}

beforeAll(async () => {
  stack = localStack()
  const admin = adminClient(stack)
  aId = await resetUser(admin, A_EMAIL)
  bId = await resetUser(admin, B_EMAIL)

  // B: fully signed in with MFA so B's row exists and is a real target.
  const b = await signInAal1(stack, B_EMAIL)
  await enrollTotp(b.client)

  // A: aal2 session (MFA verified).
  const a = await signInAal1(stack, A_EMAIL)
  await enrollTotp(a.client)
  aAal2 = a.client
  aAal2Session = (await a.client.auth.getSession()).data.session as Session

  // A again, fresh login WITHOUT completing the MFA challenge: aal1 + verified factor.
  const a1 = await signInAal1(stack, A_EMAIL)
  aAal1 = a1.client
  aAal1Session = a1.session
})

describe('no session', () => {
  it('the public key alone reads nothing', async () => {
    const { data, error } = await anonClient(stack).from('profiles').select('owner_id')
    expect(data ?? []).toEqual([])
    expect(error?.code).toBe('42501') // anon has no grant at all
  })
})

describe('MFA skipped (aal1)', () => {
  it('the aal1 session really is aal1 with an aal2 factor available', async () => {
    const { data } = await aAal1.auth.mfa.getAuthenticatorAssuranceLevel()
    expect(data).toMatchObject({ currentLevel: 'aal1', nextLevel: 'aal2' })
  })

  it('reads zero rows, even its own (SPEC §9 #3)', async () => {
    const { data, error } = await aAal1.from('profiles').select('owner_id')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('cannot update its own row', async () => {
    const { data } = await aAal1.from('profiles').update({ timezone: 'Etc/UTC' }).eq('owner_id', aId).select()
    expect(data ?? []).toEqual([])
  })

  it('cannot enroll an extra authenticator (a stolen Google session must not add its own TOTP)', async () => {
    const { error } = await aAal1.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'attacker' })
    expect(error).not.toBeNull()
  })

  it('cannot remove the verified authenticator', async () => {
    const { data: factors } = await aAal2.auth.mfa.listFactors()
    const factorId = factors?.totp[0]?.id
    expect(factorId).toBeDefined()
    const { error } = await aAal1.auth.mfa.unenroll({ factorId: factorId as string })
    expect(error).not.toBeNull()
  })
})

describe('wrong user (aal2 as A, targeting B)', () => {
  it('A sees only A', async () => {
    const { data, error } = await aAal2.from('profiles').select('owner_id')
    expect(error).toBeNull()
    expect(data).toEqual([{ owner_id: aId }])
  })

  it('filtering for B returns nothing', async () => {
    const { data } = await aAal2.from('profiles').select('owner_id').eq('owner_id', bId)
    expect(data).toEqual([])
  })

  it('updating B changes 0 rows', async () => {
    const { data } = await aAal2.from('profiles').update({ timezone: 'Etc/GMT+12' }).eq('owner_id', bId).select()
    expect(data ?? []).toEqual([])
  })

  it('deleting B removes 0 rows', async () => {
    const { data } = await aAal2.from('profiles').delete().eq('owner_id', bId).select()
    expect(data ?? []).toEqual([])
  })

  it('inserting a row owned by B is rejected', async () => {
    const { error } = await aAal2.from('profiles').insert({ owner_id: bId })
    expect(error?.code).toBe('42501')
  })

  it('B is untouched', async () => {
    const { data } = await adminClient(stack).from('profiles').select('timezone').eq('owner_id', bId).single()
    expect(data?.timezone).toBe('UTC')
  })
})

describe('forged and broken tokens', () => {
  it('CONTROL: a token signed with the local secret is accepted (so the failures below are real)', async () => {
    const token = await signWithLocalSecret(
      { sub: aId, role: 'authenticated', aud: 'authenticated', aal: 'aal2' },
      now() + 300,
    )
    const res = await restSelectProfiles(stack, token)
    expect(res.status).toBe(200)
    expect(res.body).toEqual([{ owner_id: aId }])
  })

  it('an EXPIRED token is rejected with 401', async () => {
    const token = await signWithLocalSecret(
      { sub: aId, role: 'authenticated', aud: 'authenticated', aal: 'aal2' },
      now() - 60,
    )
    expect((await restSelectProfiles(stack, token)).status).toBe(401)
  })

  it('upgrading aal1 → aal2 by editing the payload is rejected (signature)', async () => {
    const [header, , signature] = aAal1Session.access_token.split('.')
    const payload = { ...decodeJwt(aAal1Session.access_token), aal: 'aal2' }
    const forged = `${header}.${b64url(payload)}.${signature}`
    expect((await restSelectProfiles(stack, forged)).status).toBe(401)
  })

  it('swapping sub to the victim is rejected (signature)', async () => {
    const [header, , signature] = aAal2Session.access_token.split('.')
    const payload = { ...decodeJwt(aAal2Session.access_token), sub: bId }
    expect((await restSelectProfiles(stack, `${header}.${b64url(payload)}.${signature}`)).status).toBe(401)
  })

  it('alg:none is rejected', async () => {
    const payload = { sub: aId, role: 'authenticated', aal: 'aal2', exp: now() + 300 }
    const token = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(payload)}.`
    expect((await restSelectProfiles(stack, token)).status).toBe(401)
  })

  it('a service_role token signed with the wrong key is rejected', async () => {
    const token = await new SignJWT({ role: 'service_role' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(now() + 300)
      .sign(new TextEncoder().encode('attacker-guessed-secret-attacker-guessed-secret'))
    expect((await restSelectProfiles(stack, token)).status).toBe(401)
  })

  it('garbage in the Authorization header is rejected', async () => {
    expect((await restSelectProfiles(stack, 'not-a-jwt')).status).toBe(401)
  })
})

describe('signup gate through the real Auth API (decision D1)', () => {
  it('the admin API cannot create a non-allowlisted user', async () => {
    const { error } = await adminClient(stack).auth.admin.createUser({
      email: 'stranger@gmail.com',
      password: 'whatever-password-123',
      email_confirm: true,
    })
    expect(error).not.toBeNull()
  })

  it('public sign-up with a non-allowlisted email fails', async () => {
    const { data, error } = await anonClient(stack).auth.signUp({
      email: 'stranger2@gmail.com',
      password: 'whatever-password-123',
    })
    expect(error).not.toBeNull()
    expect(data.user).toBeNull()
  })
})

describe('sign-out', () => {
  it('global sign-out revokes the refresh token', async () => {
    const { client, session } = await signInAal1(stack, B_EMAIL)
    await client.auth.signOut({ scope: 'global' })
    const { error } = await anonClient(stack).auth.refreshSession({ refresh_token: session.refresh_token })
    expect(error).not.toBeNull()
  })
})
