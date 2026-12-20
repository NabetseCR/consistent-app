import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(120_000)

// A recurring transfer is created with no category and recorded through the
// real insert with the recurring link: what arrived is asked when recording,
// the date leaves Due for good, and both balances follow.
test('records a recurring transfer from colones to dollars, asking what arrived', async ({ page }) => {
  await signInAsOwner(page)
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await finances.getByRole('link', { name: 'Setup' }).click()
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('520')
  await rates.getByLabel('Rate currency').fill('CRC')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await expect(rates.getByText('1 USD ≈ 520 CRC')).toBeVisible()
  const accounts = page.getByRole('region', { name: 'Accounts' })
  for (const [name, currency] of [['BAC Colones', 'CRC'], ['BAC Dólares', 'USD']] as const) {
    await accounts.getByLabel('Account name').fill(name)
    await accounts.getByLabel('Currency').selectOption(currency)
    await accounts.getByRole('button', { name: 'Add account' }).click()
    await expect(accounts.getByRole('listitem', { name })).toBeVisible()
  }

  await finances.getByRole('link', { name: 'Recurring' }).click()
  const form = page.getByRole('form', { name: 'New recurring item' })
  await form.getByLabel('Transfer').check()
  await form.getByLabel('Name').fill('Savings')
  await form.getByLabel('Amount').fill('52000')
  await form.getByLabel('Account').selectOption('BAC Colones')
  await form.getByLabel('To').selectOption('BAC Dólares')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('listitem', { name: 'Savings' })).toContainText('Transfer · BAC Colones → BAC Dólares')

  await finances.getByRole('link', { name: 'Transactions' }).click()
  const due = page.getByRole('region', { name: 'Due' })
  await due.getByRole('button', { name: 'Record Savings' }).click()
  const recorder = due.getByRole('form', { name: 'Record Savings' })
  await recorder.getByLabel('Arrived').fill('100')
  await recorder.getByRole('button', { name: 'Record' }).click()
  const transfers = page.getByRole('region', { name: 'Transfers' })
  await expect(transfers.getByRole('listitem', { name: 'BAC Colones to BAC Dólares' })).toContainText('CRC 52,000.00 → $100.00')
  await page.reload()
  await expect(transfers.getByRole('listitem', { name: 'BAC Colones to BAC Dólares' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Due' })).toBeHidden()

  await finances.getByRole('link', { name: 'Setup' }).click()
  await expect(accounts.getByRole('listitem', { name: 'BAC Colones' })).toContainText('Balance -CRC 52,000.00')
  await expect(accounts.getByRole('listitem', { name: 'BAC Dólares' })).toContainText('Balance $100.00')
})
