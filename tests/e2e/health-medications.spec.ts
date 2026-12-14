import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner adds a medication, its dose for today appears and is marked taken', async ({ page }) => {
  const name = `Med ${Date.now()}` // unique: the local database may keep earlier runs
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Health' }).click()
  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Care' }).click()

  const form = page.getByRole('form', { name: 'New medication' })
  await form.getByLabel('Medication name').fill(name)
  await form.getByLabel('Dose').fill('1 tablet')
  await form.getByLabel('Time').fill('00:01') // any time today, so today's dose exists
  await form.getByRole('button', { name: 'Add time' }).click()
  await form.getByRole('button', { name: 'Add medication' }).click()

  // The database expanded the schedule (trigger) into today's dose.
  const doseItem = page.getByRole('listitem', { name: `${name} at 00:01` })
  await doseItem.getByRole('button', { name: 'Taken' }).click()
  await page.reload()
  await expect(page.getByRole('listitem', { name: `${name} at 00:01` }).getByText('Taken')).toBeVisible()
})
