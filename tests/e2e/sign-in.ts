import { expect, type Page } from '@playwright/test'
import { adminClient, enrollTotp, localStack, resetUser, signInAal1 } from '../integration/local-stack'

/** Allowlisted in supabase/seed.sql. Exists on the LOCAL stack only. */
export const OWNER_EMAIL = 'e2e-owner@test.local'
const TOTP_PERIOD_MS = 30_000

/**
 * Creates a fresh owner with a verified TOTP factor, then hands the browser an
 * aal1 (password-only) session. The app has no password form: the test drives
 * the REAL TOTP challenge screen, which is the half of the gate that the UI owns.
 */
export async function seedOwnerAtAal1(page: Page) {
  const stack = localStack()
  await resetUser(adminClient(stack), OWNER_EMAIL)
  const enrolling = await signInAal1(stack, OWNER_EMAIL)
  const { totp } = await enrollTotp(enrolling.client)
  const enrolledAt = Date.now()
  const { session } = await signInAal1(stack, OWNER_EMAIL)

  // supabase-js keeps the session in localStorage under sb-<first host label>-auth-token.
  const storageKey = `sb-${new URL(stack.url).hostname.split('.')[0]}-auth-token`
  await page.goto('/')
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [storageKey, JSON.stringify(session)] as const)

  /** A code from a later 30 s window than the one used to enroll, so it can't be rejected as reused. */
  async function freshCode(): Promise<string> {
    const window = (t: number) => Math.floor(t / TOTP_PERIOD_MS)
    const wait = window(Date.now()) === window(enrolledAt) ? (window(enrolledAt) + 1) * TOTP_PERIOD_MS - Date.now() + 500 : 0
    if (wait > 0) await page.waitForTimeout(wait)
    return totp.generate()
  }

  return { freshCode }
}

/** Fresh owner, through the TOTP challenge, landing on Home with an aal2 session. */
export async function signInAsOwner(page: Page) {
  const { freshCode } = await seedOwnerAtAal1(page)
  await page.reload()
  await page.getByLabel('6-digit code').fill(await freshCode())
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
}
