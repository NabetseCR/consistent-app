import { expect, test, type Page } from '@playwright/test'
import { adminClient, enrollTotp, localStack, resetUser, signInAal1 } from '../integration/local-stack'

const TOTP_PERIOD_MS = 30_000
/** Owners allowlisted in supabase/seed.sql (LOCAL stack only): one per parallel worker. */
const OWNERS = 4

/** This worker's own owner, so workers never touch each other's user or data. */
export function ownerEmail(): string {
  const slot = test.info().parallelIndex
  if (slot >= OWNERS) throw new Error(`Only ${OWNERS} e2e owners are allowlisted in supabase/seed.sql; lower workers.`)
  return `e2e-owner-${slot}@test.local`
}

/** Writes a session where supabase-js keeps it: localStorage, under sb-<first host label>-auth-token. */
async function storeSession(page: Page, url: string, session: unknown) {
  const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
  await page.goto('/')
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [storageKey, JSON.stringify(session)] as const)
}

/**
 * Creates a fresh owner with a verified TOTP factor, then hands the browser an
 * aal1 (password-only) session. The app has no password form: the test drives
 * the REAL TOTP challenge screen, which is the half of the gate that the UI owns.
 */
export async function seedOwnerAtAal1(page: Page) {
  const stack = localStack()
  const email = ownerEmail()
  await resetUser(adminClient(stack), email)
  const enrolling = await signInAal1(stack, email)
  const { totp } = await enrollTotp(enrolling.client)
  const enrolledAt = Date.now()
  const { session } = await signInAal1(stack, email)
  await storeSession(page, stack.url, session)

  /** A code from a later 30 s window than the one used to enroll, so it can't be rejected as reused. */
  async function freshCode(): Promise<string> {
    const window = (t: number) => Math.floor(t / TOTP_PERIOD_MS)
    const wait = window(Date.now()) === window(enrolledAt) ? (window(enrolledAt) + 1) * TOTP_PERIOD_MS - Date.now() + 500 : 0
    if (wait > 0) await page.waitForTimeout(wait)
    return totp.generate()
  }

  return { freshCode }
}

/**
 * Fresh owner landing on Home with an aal2 session. Enrolling the TOTP factor
 * already verifies a code and returns an aal2 session, so this skips the
 * challenge screen and never waits for the next 30 s code window. The screen
 * itself is driven by finances-shell.spec.ts through seedOwnerAtAal1.
 */
export async function signInAsOwner(page: Page) {
  const stack = localStack()
  const email = ownerEmail()
  await resetUser(adminClient(stack), email)
  const { client } = await signInAal1(stack, email)
  await enrollTotp(client)
  const { data, error } = await client.auth.getSession()
  if (error || !data.session) throw error ?? new Error('enrolling TOTP returned no session')
  await storeSession(page, stack.url, data.session)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
}
