import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

// SPEC acceptance 5, in this owner's home currency (USD): a 100 Food budget,
// 30 spent in USD and 12,500 CRC at 500 per USD (= 25) show 55 spent and 45
// remaining, both on the dashboard and on the budget screen.
test('mixed-currency spending shows the same remaining on Home and on Budget', async ({ page }) => {
  await signInAsOwner(page)
  const main = page.getByRole('navigation', { name: 'Main' })
  const finances = page.getByRole('navigation', { name: 'Finances' })
  await main.getByRole('link', { name: 'Finances' }).click()
  await finances.getByRole('link', { name: 'Setup' }).click()
  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  await expect(page.getByRole('region', { name: 'Needs' }).getByText('Food')).toBeVisible()
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('500')
  await rates.getByLabel('Rate currency').fill('CRC')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await expect(rates.getByText('1 USD ≈ 500 CRC')).toBeVisible()

  await finances.getByRole('link', { name: 'Budget' }).click()
  await page.getByRole('button', { name: 'Start an empty plan' }).click()
  await page.getByLabel('Planned for Food').fill('100')
  await page.getByLabel('Planned for Food').press('Enter')
  await expect(page.getByText('$100.00 left')).toBeVisible()

  await finances.getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  const list = page.getByRole('list', { name: 'Transactions' })
  await form.getByLabel('Amount').fill('30')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('$30.00')).toBeVisible()
  await form.getByLabel('Amount').fill('12,500')
  await form.getByLabel('Currency').selectOption('CRC')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('≈ $25.00')).toBeVisible()

  await finances.getByRole('link', { name: 'Budget' }).click()
  await expect(page.getByText('$45.00 left')).toBeVisible()

  await main.getByRole('link', { name: 'Home' }).click()
  const money = page.getByRole('region', { name: 'Money' })
  await expect(money.getByRole('listitem', { name: 'Food' })).toContainText('$55.00 spent · $45.00 left')
  await expect(money).toContainText('$55.00 spent of $100.00 planned')
})
