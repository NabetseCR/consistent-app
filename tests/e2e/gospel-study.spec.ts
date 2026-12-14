import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner logs a study session and it starts the streak, in their time zone', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gospel' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Study' })).toBeVisible()

  const form = page.getByRole('form', { name: 'Log study' })
  await form.getByLabel('Book').selectOption('John')
  await form.getByLabel('Chapter').selectOption('3')
  await form.getByLabel('Verses (optional)').fill('16-17')
  await form.getByLabel('Minutes (optional)').fill('20')
  await form.getByLabel('Notes (optional)').fill('For God so loved the world.')
  await form.getByRole('button', { name: 'Log study' }).click()

  // Saved through RLS, and the streak view's "today" (profile time zone, adopted
  // from this browser) matches the browser's own date, so today counts.
  await page.reload()
  await expect(page.getByRole('list', { name: 'Study entries' }).getByText('John 3:16-17').first()).toBeVisible()
  await expect(page.getByText('Current streak').locator('+ dd')).not.toHaveText('0 days')
  await expect(page.getByLabel(/, studied, today$/)).toBeVisible()
})
