import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

test('owner sets up the catalog, then logs, budgets, pays a debt and funds a goal', async ({ page }) => {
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

  // Stored as typed (numeric, read back as text): shown exactly as entered.
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('520')
  await rates.getByLabel('Rate currency').fill('CRC')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Exchange rates' }).getByText('1 USD ≈ 520 CRC')).toBeVisible()

  // Any currency joins the pickers once it has a rate (yen for a trip).
  const ratesAgain = page.getByRole('region', { name: 'Exchange rates' })
  await ratesAgain.getByLabel('Rate', { exact: true }).fill('150')
  await ratesAgain.getByLabel('Rate currency').fill('jpy')
  await ratesAgain.getByRole('button', { name: 'Add rate' }).click()
  await expect(ratesAgain.getByText('1 USD ≈ 150 JPY')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Accounts' }).getByLabel('Currency').locator('option', { hasText: 'JPY' })).toHaveCount(1)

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
  // budget_shares: 100 planned and 48.08 spent of 1,000 expected income (all of it recorded).
  await expect(page.getByRole('group', { name: 'Needs', exact: true })).toContainText('Planned 10% · spent 4.8% of expected income · target 50%')

  // Debts and goals: one expense both counts in the budget and moves the debt or goal (SQL views).
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await finances.getByRole('link', { name: 'Debts' }).click()
  const newDebt = page.getByRole('form', { name: 'New debt' })
  await newDebt.getByLabel('Debt name').fill('Car loan')
  await newDebt.getByLabel('Balance').fill('5,000,000')
  await newDebt.getByLabel('Currency').selectOption('CRC')
  await newDebt.getByLabel('Since').fill('2026-01-01')
  await newDebt.getByLabel('Monthly installment (optional)').fill('200,000')
  await newDebt.getByRole('button', { name: 'Add debt' }).click()
  await expect(page.getByRole('listitem', { name: 'Car loan' })).toContainText('25 installments left')

  await finances.getByRole('link', { name: 'Goals' }).click()
  const newGoal = page.getByRole('form', { name: 'New goal' })
  await newGoal.getByLabel('Goal name').fill('Trip')
  await newGoal.getByLabel('Target amount').fill('1000')
  await newGoal.getByLabel('Target date').fill('2027-06-01')
  await newGoal.getByRole('button', { name: 'Add goal' }).click()
  await expect(page.getByRole('listitem', { name: 'Trip' })).toContainText('$0.00 of $1,000.00')

  await finances.getByRole('link', { name: 'Transactions' }).click()
  await form.getByLabel('Expense').check()
  await form.getByLabel('Link').selectOption('Pays Car loan')
  await form.getByLabel('Amount').fill('200,000')
  await form.getByLabel('Category').selectOption('Car')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('Pays Car loan')).toBeVisible()
  await form.getByLabel('Link').selectOption('Funds Trip')
  await form.getByLabel('Amount').fill('250')
  await form.getByLabel('Category').selectOption('Travel')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('Funds Trip')).toBeVisible()

  await finances.getByRole('link', { name: 'Debts' }).click()
  await expect(page.getByRole('listitem', { name: 'Car loan' })).toContainText('24 installments left')
  await finances.getByRole('link', { name: 'Goals' }).click()
  await expect(page.getByRole('listitem', { name: 'Trip' })).toContainText('$250.00 of $1,000.00')
  await finances.getByRole('link', { name: 'Budget' }).click()
  await expect(page.getByRole('group', { name: 'Savings', exact: true })).toContainText('spent 25%')
})
