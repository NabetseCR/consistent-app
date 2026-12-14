import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner adds the starter habits and completes the water goal for today', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Health' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Habits' })).toBeVisible()

  // The local database keeps earlier runs: the starters exist after the first one.
  const starters = page.getByRole('button', { name: 'Add starter habits' })
  await expect(starters.or(page.getByRole('list', { name: "Today's habits" }))).toBeVisible()
  if (await starters.isVisible()) await starters.click()
  const water = page.getByRole('listitem', { name: 'Water' })
  await expect(water).toContainText('/ 8')

  // SPEC #11: up to 8 of 8, saved through RLS and read back from habit_today.
  const plus = water.getByRole('button', { name: 'Add one to Water' })
  for (let i = 0; i < 8 && !(await water.getByText('Complete').isVisible()); i++) {
    await plus.click()
    await expect(water).toContainText(`${i + 1} / 8`)
  }
  await page.getByRole('listitem', { name: 'Read scriptures' }).getByRole('checkbox').check()
  await page.reload()
  await expect(page.getByRole('listitem', { name: 'Water' }).getByText('Complete')).toBeVisible()
  await page.getByLabel('Calendar for').selectOption('Water')
  await expect(page.getByLabel(/, complete, today$/)).toBeVisible()
})
