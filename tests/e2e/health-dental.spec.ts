import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner logs a cleaning and sees the next one due 6 months later; only dental visits show', async ({ page }) => {
  const stamp = Date.now() // unique names: the local database may keep earlier runs
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Health' }).click()

  // A medical appointment, which the dental view must leave out.
  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Care' }).click()
  const appointment = page.getByRole('form', { name: 'New appointment' })
  await appointment.getByLabel('Provider').fill(`GP ${stamp}`)
  await appointment.getByLabel('Date').fill(new Date(Date.now() + 5 * 86_400_000).toLocaleDateString('en-CA'))
  await appointment.getByRole('button', { name: 'Add appointment' }).click()
  await expect(page.getByRole('list', { name: 'Upcoming appointments' })).toContainText(`GP ${stamp}`)

  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Dental' }).click()
  await page.getByLabel('Clean every').selectOption('6')
  const form = page.getByRole('form', { name: 'Log a cleaning' })
  await form.getByLabel('Dentist').fill(`Dra. ${stamp}`)
  await form.getByLabel('Treatment notes (optional)').fill('No cavities')
  await form.getByRole('button', { name: 'Log cleaning' }).click()

  // SPEC #14, from the dental_status view after a reload.
  const today = new Date()
  // Like Postgres: Dec 31 plus 6 months is Jun 30, not Jul 1 (day 0 is the month before's last day).
  const lastDay = new Date(Date.UTC(today.getFullYear(), today.getMonth() + 7, 0)).getUTCDate()
  const due = new Date(Date.UTC(today.getFullYear(), today.getMonth() + 6, Math.min(today.getDate(), lastDay)))
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  await page.reload()
  await expect(page.getByText('Last cleaning').locator('+ dd')).toHaveText(fmt.format(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))))
  await expect(page.getByText('Next cleaning due').locator('+ dd')).toHaveText(fmt.format(due))
  const history = page.getByRole('list', { name: 'Dental history' })
  await expect(history).toContainText(`Dra. ${stamp}`)
  await expect(history).not.toContainText(`GP ${stamp}`)
})
