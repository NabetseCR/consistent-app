import { expect, test } from '@playwright/test'

// Step 1 smoke: a visitor with no session sees only the sign-in screen.
// Full Google + TOTP sign-in E2E is deferred (see docs/setup.md, "Open items").
test('a visitor without a session only sees Google sign-in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /sign in with google/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: /security/i })).toHaveCount(0)
  await expect(page.getByText(/home currency/i)).toHaveCount(0)
})

test('deep links do not bypass the gate', async ({ page }) => {
  await page.goto('/settings/anything')
  await expect(page.getByRole('button', { name: /sign in with google/i })).toBeVisible()
})
