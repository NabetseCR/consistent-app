import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner fills in the profile, logs two weights and sees the average and BMI', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Health' }).click()
  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Body' }).click()

  // The local database may keep the profile from an earlier run.
  const profile = page.getByRole('form', { name: 'Body profile' })
  const edit = page.getByRole('button', { name: 'Edit profile' })
  await expect(profile.or(edit)).toBeVisible()
  if (await edit.isVisible()) await edit.click()
  await profile.getByLabel('Sex').selectOption('male')
  await profile.getByLabel('Birth date').fill('1986-05-10')
  await profile.getByLabel('Height (cm)').fill('180')
  await profile.getByLabel('Activity').selectOption('moderate')
  await profile.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText(/^Male · \d+ years · 180 cm · Moderately active$/)).toBeVisible()

  const form = page.getByRole('form', { name: 'Log weight' })
  const log = async (daysAgo: number, weight: string) => {
    await form.getByLabel('Date').fill(new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA'))
    await form.getByLabel('Weight (kg)').fill(weight)
    await form.getByRole('button', { name: 'Log weight' }).click()
    await expect(form.getByLabel('Weight (kg)')).toHaveValue('')
  }
  await log(2, '82')
  await log(0, '99')
  await log(0, '80') // the same day again corrects it

  // Read back from the body_status view after a reload.
  await page.reload()
  await expect(page.getByText('Weight', { exact: true }).locator('+ dd')).toHaveText('80 kg')
  await expect(page.getByText('BMI', { exact: true }).locator('+ dd')).toHaveText('24.7 · Normal weight')
  await expect(page.getByRole('img', { name: /^Weight from/ })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Measurements' }).getByRole('listitem').first()).toContainText('80 kg')
})
