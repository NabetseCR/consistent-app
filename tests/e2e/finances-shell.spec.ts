import { expect, test } from '@playwright/test'
import { seedOwnerAtAal1 } from './sign-in'

const financeScreens = ['Setup', 'Transactions', 'Recurring', 'Budget', 'Goals', 'Debts']

// Real Auth + REST on the local stack; may wait up to one TOTP window (30 s).
test.setTimeout(90_000)

test('owner passes the TOTP gate, walks the finance screens and signs out', async ({ page }) => {
  const { freshCode } = await seedOwnerAtAal1(page)
  await page.reload()

  // aal1 is not enough: the app asks for the authenticator code first.
  await expect(page.getByRole('heading', { name: 'Enter your authenticator code' })).toBeVisible()
  await page.getByLabel('6-digit code').fill(await freshCode())
  await page.getByRole('button', { name: 'Verify' }).click()

  // aal2: the shell renders and the dashboard reads the owner's rows through RLS.
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Today' }).getByText('No doses due today.')).toBeVisible()

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/finances/transactions')

  const financesNav = page.getByRole('navigation', { name: 'Finances' })
  for (const screen of financeScreens) {
    await financesNav.getByRole('link', { name: screen }).click()
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/finances/${screen.toLowerCase()}`)
    await expect(page.getByRole('heading', { level: 2, name: screen })).toBeVisible()
  }

  await page.getByRole('button', { name: /sign out/i }).click()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()

  // The session is gone, not just hidden: a reload stays signed out.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})
