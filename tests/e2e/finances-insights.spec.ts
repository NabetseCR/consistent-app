import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(120_000)

// The real finance_health function with RLS: this month's income and spending
// become a savings rate, worded on the Insights page.
test('sees this month\'s savings rate on Insights', async ({ page }) => {
  await signInAsOwner(page)
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await finances.getByRole('link', { name: 'Setup' }).click()
  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  await expect(page.getByRole('region', { name: 'Income' }).getByText('Salary')).toBeVisible()

  await finances.getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  const list = page.getByRole('list', { name: 'Transactions' })
  await form.getByLabel('Amount').fill('250')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('$250.00')).toBeVisible()
  await form.getByLabel('Income').check()
  await form.getByLabel('Amount').fill('1000')
  await form.getByLabel('Category').selectOption('Salary')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('+$1,000.00')).toBeVisible()

  await finances.getByRole('link', { name: 'Insights' }).click()
  await expect(page.getByRole('region', { name: 'Savings rate' }))
    .toContainText('This month 75% · you kept $750.00 of $1,000.00')
  await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('$0.00')
})
