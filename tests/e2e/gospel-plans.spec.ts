import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner creates a reading plan, ticks readings off and sees progress', async ({ page }) => {
  const name = `Mark ${Date.now()}` // unique: the local database keeps earlier runs
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gospel' }).click()
  await page.getByRole('navigation', { name: 'Gospel' }).getByRole('link', { name: 'Plans' }).click()

  const form = page.getByRole('form', { name: 'New plan' })
  await form.getByLabel('Plan name').fill(name)
  await form.getByLabel('Book').selectOption('Mark')
  await form.getByLabel('To chapter').selectOption('10')
  await form.getByRole('button', { name: 'Create plan' }).click()

  const plan = page.getByRole('listitem', { name })
  for (const chapter of [1, 2, 3]) await plan.getByRole('button', { name: `Mark Mark ${chapter} done` }).click()

  // SPEC #17, read back from the reading_plan_progress view.
  await page.reload()
  await expect(page.getByRole('listitem', { name }).getByText('3 of 10 · 30%')).toBeVisible()
  await expect(page.getByRole('listitem', { name }).getByText('Next: Mark 4')).toBeVisible()
})
