import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(120_000)

// A transfer goes through the real insert (to_amount, currency trigger, RLS):
// what left lowers one balance, what arrived raises the other, in its currency.
test('moves colones into a dollar account and both balances follow', async ({ page }) => {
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

  await finances.getByRole('link', { name: 'Transactions' }).click()
  const card = page.getByRole('region', { name: 'Transfers' })
  await card.getByRole('button', { name: 'New transfer' }).click()
  const form = card.getByRole('form', { name: 'New transfer' })
  await form.getByLabel('From').selectOption('BAC Colones')
  await form.getByLabel('To').selectOption('BAC Dólares')
  await form.getByLabel('Amount').fill('52000')
  await form.getByLabel('Arrived').fill('100')
  await form.getByRole('button', { name: 'Save transfer' }).click()
  await expect(card.getByRole('listitem', { name: 'BAC Colones to BAC Dólares' })).toContainText('CRC 52,000.00 → $100.00')

  await finances.getByRole('link', { name: 'Setup' }).click()
  await expect(accounts.getByRole('listitem', { name: 'BAC Colones' })).toContainText('Balance -CRC 52,000.00')
  await expect(accounts.getByRole('listitem', { name: 'BAC Dólares' })).toContainText('Balance $100.00')
})
