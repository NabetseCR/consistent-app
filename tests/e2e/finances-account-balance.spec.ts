import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(120_000)

// The balance comes from the account_balances view: the one entered on a date,
// plus every movement since. Logging an expense on the account must lower it.
test('sets an account balance, sees an expense lower it, and sees it on Home', async ({ page }) => {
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
  const row = accounts.getByRole('listitem', { name: 'BAC Colones' })
  await expect(row).toContainText('Balance CRC 0.00')

  await row.getByRole('button', { name: 'Set balance of BAC Colones' }).click()
  const opening = accounts.getByRole('form', { name: 'Balance of BAC Colones' })
  await opening.getByLabel('Balance').fill('100000')
  await opening.getByRole('button', { name: 'Save' }).click()
  await expect(row).toContainText('Balance CRC 100,000.00')

  await finances.getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  await form.getByLabel('Amount').fill('20000')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByLabel('Account').selectOption('BAC Colones')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(page.getByRole('list', { name: 'Transactions' }).getByText('≈ $40.00')).toBeVisible()

  await finances.getByRole('link', { name: 'Setup' }).click()
  await expect(page.getByRole('region', { name: 'Accounts' }).getByRole('listitem', { name: 'BAC Colones' })).toContainText('Balance CRC 80,000.00')

  // Home shows the same balance every day, converted by balances_in_base.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
  const money = page.getByRole('region', { name: 'Money' })
  await expect(money).toContainText('Total balance $160.00')
  await expect(money.getByRole('list', { name: 'Accounts' }).getByRole('listitem', { name: 'BAC Colones' })).toContainText('CRC 80,000.00 ≈ $160.00')
})
