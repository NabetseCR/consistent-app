import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

test('owner sets up the catalog, then logs a CRC expense and budgets against it', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await page.getByRole('navigation', { name: 'Finances' }).getByRole('link', { name: 'Setup' }).click()

  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  const needs = page.getByRole('region', { name: 'Needs' })
  await expect(needs.getByText('50% target')).toBeVisible()
  await expect(needs.getByText('Food')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Income' }).getByText('Salary')).toBeVisible()

  await needs.getByLabel('New category in Needs').fill('Internet')
  await needs.getByRole('button', { name: 'Add' }).click()
  await expect(needs.getByText('Internet')).toBeVisible()

  // Saved in the database through RLS, not just in the cache.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Needs' }).getByText('Internet')).toBeVisible()

  const accounts = page.getByRole('region', { name: 'Accounts' })
  await accounts.getByLabel('Account name').fill('BAC Colones')
  await accounts.getByLabel('Currency').selectOption('CRC')
  await accounts.getByLabel('Type').selectOption('savings')
  await accounts.getByRole('button', { name: 'Add account' }).click()
  await expect(accounts.getByText('Savings · CRC')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Accounts' }).getByText('BAC Colones')).toBeVisible()

  // Stored as rate_to_base 0.001923 (numeric, read back as text), shown inverted.
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('520')
  await rates.getByLabel('Rate currency').selectOption('CRC')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Exchange rates' }).getByText('1 USD ≈ 520.02 CRC')).toBeVisible()

  // Transactions: the rate is prefilled, amount_base is computed by Postgres, the view sums it.
  await page.getByRole('navigation', { name: 'Finances' }).getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  await form.getByLabel('Amount').fill('25,000')
  await form.getByLabel('Currency').selectOption('CRC')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByRole('button', { name: 'Log' }).click()
  const list = page.getByRole('list', { name: 'Transactions' })
  await expect(list.getByText('≈ $48.08')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Spent', { exact: true }).locator('xpath=following-sibling::dd')).toHaveText('$48.08')

  await form.getByLabel('Income').check()
  await form.getByLabel('Amount').fill('1000')
  await form.getByLabel('Category').selectOption('Salary')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('+$1,000.00')).toBeVisible()

  // Budget: plan Food, then budget_vs_actual (a SQL view) gives what is left.
  await page.getByRole('navigation', { name: 'Finances' }).getByRole('link', { name: 'Budget' }).click()
  await page.getByRole('button', { name: 'Start an empty plan' }).click()
  await page.getByLabel('Planned for Food').fill('100')
  await page.getByLabel('Planned for Food').press('Enter')
  await expect(page.getByText('$51.92 left')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Planned for Food')).toHaveValue('100.00')
  await expect(page.getByRole('list', { name: 'Spending by category' }).getByText('$48.08')).toBeVisible()
  // bucket_vs_target: 100 planned and 48.08 spent of 1,000 income.
  await expect(page.getByRole('group', { name: 'Needs' })).toContainText('Planned 10% · spent 4.8% of income · target 50%')
})
