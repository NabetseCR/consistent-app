import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner books an appointment and sees it upcoming with its reminders', async ({ page }) => {
  const provider = `Dr. ${Date.now()}` // unique: the local database may keep earlier runs
  const inThreeDays = new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('en-CA')
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Health' }).click()
  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Care' }).click()

  const form = page.getByRole('form', { name: 'New appointment' })
  await form.getByLabel('Provider').fill(provider)
  await form.getByLabel('Date').fill(inThreeDays)
  await form.getByLabel('Time').fill('10:15')
  await form.getByLabel('Reason (optional)').fill('Checkup')
  await form.getByRole('button', { name: 'Add appointment' }).click()

  // SPEC #13 (lead times stored; the push itself ships with reminders, step 7).
  await page.reload()
  const item = page.getByRole('list', { name: 'Upcoming appointments' }).getByRole('listitem').filter({ hasText: provider })
  await expect(item).toContainText('10:15')
  await expect(item).toContainText('Reminders 1 day and 1 hour before')
})
