import { expect, test } from '@playwright/test'

// Smoke: a visitor with no session sees only the sign-in screen.
// The signed-in path (TOTP gate → shell) is covered by finances-shell.spec.ts.
test('a visitor without a session only sees Google sign-in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /security/i })).toHaveCount(0)
  await expect(page.getByText(/home currency/i)).toHaveCount(0)
})

test('deep links do not bypass the gate', async ({ page }) => {
  await page.goto('/settings/anything')
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})
