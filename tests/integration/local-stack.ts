import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { execSync } from 'node:child_process'
import { TOTP } from 'otpauth'

export type Stack = {
  url: string
  publishableKey: string
  secretKey: string
  jwtSecret: string
}

/**
 * Reads connection details of the LOCAL stack only. In CI the same values come
 * from `supabase status -o env`. These are well-known local dev values, never
 * real project keys.
 */
export function localStack(): Stack {
  // `supabase` resolves from node_modules/.bin (pnpm adds it to PATH for scripts).
  const raw = execSync('supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const env = Object.fromEntries(
    raw
      .split(/\r?\n/)
      .map((line) => /^([A-Z_]+)="?(.*?)"?$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => [m[1], m[2]]),
  ) as Record<string, string | undefined>

  const pick = (...names: string[]) => {
    for (const n of names) if (env[n]) return env[n]
    throw new Error(`supabase status did not print any of: ${names.join(', ')}`)
  }
  const url = pick('API_URL')
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error(`Refusing to run attack tests against a non-local URL: ${url}`)
  }
  return {
    url,
    publishableKey: pick('PUBLISHABLE_KEY', 'ANON_KEY'),
    secretKey: pick('SECRET_KEY', 'SERVICE_ROLE_KEY'),
    jwtSecret: pick('JWT_SECRET'),
  }
}

const noPersist = { auth: { persistSession: false, autoRefreshToken: false } } as const

export const anonClient = (s: Stack) => createClient(s.url, s.publishableKey, noPersist)
export const adminClient = (s: Stack) => createClient(s.url, s.secretKey, noPersist)

export const TEST_PASSWORD = 'local-only-test-password-1'

export async function resetUser(admin: SupabaseClient, email: string): Promise<string> {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  for (const u of data.users.filter((u) => u.email === email)) {
    await admin.auth.admin.deleteUser(u.id)
  }
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: true,
  })
  if (error) throw error
  return created.user.id
}

/** Signs in with password → aal1 session. */
export async function signInAal1(s: Stack, email: string) {
  const client = anonClient(s)
  const { data, error } = await client.auth.signInWithPassword({ email, password: TEST_PASSWORD })
  if (error) throw error
  return { client, session: data.session }
}

/** Enrolls a real TOTP factor and verifies it → aal2 session. Returns the TOTP secret. */
export async function enrollTotp(client: SupabaseClient) {
  const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'test' })
  if (error) throw error
  const totp = new TOTP({ secret: data.totp.secret })
  const { error: vErr } = await client.auth.mfa.challengeAndVerify({ factorId: data.id, code: totp.generate() })
  if (vErr) throw vErr
  return { factorId: data.id, totp }
}

/** Raw REST call, bypassing supabase-js, so we control the exact token sent. */
export async function restSelectProfiles(s: Stack, bearer: string | null) {
  const headers: Record<string, string> = { apikey: s.publishableKey }
  if (bearer !== null) headers.Authorization = `Bearer ${bearer}`
  const res = await fetch(`${s.url}/rest/v1/profiles?select=owner_id`, { headers })
  const body: unknown = await res.json().catch(() => null)
  return { status: res.status, body }
}
