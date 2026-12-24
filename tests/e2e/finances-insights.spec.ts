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

// bucket_distribution and top_categories: last month's spending, as a share of
// last month's income, against the 50/30/20 targets.
test('sees where last month\'s money went on Insights', async ({ page }) => {
  await signInAsOwner(page)
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await finances.getByRole('link', { name: 'Setup' }).click()
  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  await expect(page.getByRole('region', { name: 'Income' }).getByText('Salary')).toBeVisible()

  const now = new Date()
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 10).toLocaleDateString('en-CA')
  await finances.getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  await form.getByLabel('Amount').fill('400')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByLabel('Date').fill(lastMonth)
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(form.getByLabel('Amount')).toHaveValue('')
  await form.getByLabel('Income').check()
  await form.getByLabel('Amount').fill('1000')
  await form.getByLabel('Category').selectOption('Salary')
  await form.getByLabel('Date').fill(lastMonth)
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(form.getByLabel('Amount')).toHaveValue('')

  await finances.getByRole('link', { name: 'Insights' }).click()
  const where = page.getByRole('region', { name: 'Where it went' })
  await expect(where).toContainText('$400.00 spent of $1,000.00 income')
  await expect(where.getByRole('listitem', { name: 'Needs', exact: true })).toContainText('40% of income · target 50% · within target')
  await expect(where.getByRole('list', { name: 'Top categories' })).toContainText('Food · Needs$400.00 · 100% of spending')
})

// balance_projection: a monthly colones bill from today, at today's rate, takes
// the balance below zero this month and keeps lowering it for six months.
test('sees the balance ahead from a recurring item on Insights', async ({ page }) => {
  await signInAsOwner(page)
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await finances.getByRole('link', { name: 'Setup' }).click()
  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  await expect(page.getByRole('region', { name: 'Needs' }).getByText('Food')).toBeVisible()
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('500')
  await rates.getByLabel('Rate currency').fill('CRC')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await expect(rates.getByText('1 USD ≈ 500 CRC')).toBeVisible()
  const accounts = page.getByRole('region', { name: 'Accounts' })
  await accounts.getByLabel('Account name').fill('BAC Colones')
  await accounts.getByLabel('Currency').selectOption('CRC')
  await accounts.getByRole('button', { name: 'Add account' }).click()
  await expect(accounts.getByText('BAC Colones')).toBeVisible()

  await finances.getByRole('link', { name: 'Recurring' }).click()
  const form = page.getByRole('form', { name: 'New recurring item' })
  await form.getByLabel('Name').fill('Rent')
  await form.getByLabel('Amount').fill('25000')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('listitem', { name: 'Rent' })).toBeVisible()

  await finances.getByRole('link', { name: 'Insights' }).click()
  const ahead = page.getByRole('region', { name: 'Balance ahead' })
  const now = new Date()
  const thisMonth = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const sixth = new Date(now.getFullYear(), now.getMonth() + 5, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  await expect(ahead).toContainText(`By the end of ${sixth} -$300.00, from $0.00 today, with your recurring items.`)
  await expect(ahead.getByRole('status')).toHaveText(`Your balance goes below zero in ${thisMonth}.`)
  await expect(ahead.getByRole('listitem').first()).toContainText(`Rest of ${thisMonth}-$50.00$0.00 in · $50.00 out`)
})
