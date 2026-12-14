import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner logs exercise and it counts in this week\'s minutes', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Health' }).click()
  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Exercise' }).click()

  const thisWeek = page.getByRole('list', { name: 'Minutes per week' }).getByRole('listitem').first()
  const before = Number((await thisWeek.textContent())?.match(/(\d+) min/)?.[1] ?? 0)

  const form = page.getByRole('form', { name: 'Log exercise' })
  await form.getByLabel('Type').fill('Walking')
  await form.getByLabel('Minutes').fill('35')
  await form.getByLabel('Intensity (optional)').selectOption('light')
  await form.getByRole('button', { name: 'Log exercise' }).click()

  // SPEC #10, read back from the exercise_weeks view after a reload.
  await page.reload()
  await expect(page.getByRole('list', { name: 'Minutes per week' }).getByRole('listitem').first()).toHaveText(`This week${before + 35} min`)
  await expect(page.getByRole('list', { name: 'Exercise sessions' }).getByText('35 min · light').first()).toBeVisible()
})
