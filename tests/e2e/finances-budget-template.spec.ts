import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(120_000)

// The real functions (expected_income, template_lines, plan_from_template,
// budget_shares) with RLS: a colones salary becomes the month's expected income
// in dollars, a colones car loan is followed from Recurring, Food gets a fixed
// amount, the template turns them into a plan, and it all survives a reload.
test('plans the month from expected income, recurring expenses and fixed amounts', async ({ page }) => {
  await signInAsOwner(page)
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await finances.getByRole('link', { name: 'Setup' }).click()
  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  await expect(page.getByRole('region', { name: 'Needs' }).getByText('Food')).toBeVisible()
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('520')
  await rates.getByLabel('Rate currency').fill('CRC')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await expect(rates.getByText('1 USD ≈ 520 CRC')).toBeVisible()
  const accounts = page.getByRole('region', { name: 'Accounts' })
  await accounts.getByLabel('Account name').fill('BAC Colones')
  await accounts.getByLabel('Currency').selectOption('CRC')
  await accounts.getByRole('button', { name: 'Add account' }).click()
  await expect(accounts.getByRole('listitem', { name: 'BAC Colones' })).toBeVisible()

  await finances.getByRole('link', { name: 'Recurring' }).click()
  const form = page.getByRole('form', { name: 'New recurring item' })
  await form.getByLabel('Income').check()
  await form.getByLabel('Name').fill('Salary')
  await form.getByLabel('Amount').fill('520000')
  await form.getByLabel('Category').selectOption('Salary')
  await form.getByLabel('Starts').fill(`${new Date().toLocaleDateString('en-CA').slice(0, 7)}-01`)
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('listitem', { name: 'Salary' })).toBeVisible()
  await form.getByLabel('Expense').check()
  await form.getByLabel('Name').fill('Car loan')
  await form.getByLabel('Amount').fill('260000')
  await form.getByLabel('Category').selectOption('Car')
  await form.getByLabel('Starts').fill(`${new Date().toLocaleDateString('en-CA').slice(0, 7)}-01`)
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('listitem', { name: 'Car loan' })).toBeVisible()

  await finances.getByRole('link', { name: 'Budget' }).click()
  await expect(page.getByText('Expected income $1,000.00 · $0.00 recorded, $1,000.00 still to come')).toBeVisible()
  const template = page.getByRole('region', { name: 'Template' })
  await template.getByLabel('How to plan Car', { exact: true }).selectOption('Recurring expenses ($500.00)')
  await expect(template.getByText('$500.00 · 50% of income, from recurring expenses')).toBeVisible()
  await template.getByLabel('How to plan Food').selectOption('Fixed amount')
  await template.getByLabel('Amount for Food').fill('100')
  await template.getByLabel('Amount for Food').blur()
  await expect(template.getByText('$100.00 · 10% of income')).toBeVisible()
  await expect(template.getByText('Template total $600.00 · 60% of expected income')).toBeVisible()

  await page.getByRole('button', { name: 'Start from template' }).click()
  await expect(page.getByLabel('Planned for Car', { exact: true })).toHaveValue('500.00')
  await expect(page.getByLabel('Planned for Food')).toHaveValue('100.00')
  await expect(page.getByRole('group', { name: 'Needs', exact: true })).toContainText('Planned 60% · spent 0% of expected income · target 50%')
  await page.reload()
  await expect(page.getByLabel('Planned for Car', { exact: true })).toHaveValue('500.00')
  await expect(page.getByRole('region', { name: 'Template' }).getByLabel('How to plan Car', { exact: true })).toHaveValue('recurring')
  await expect(page.getByRole('region', { name: 'Template' }).getByLabel('Amount for Food')).toHaveValue('100.00')
})
