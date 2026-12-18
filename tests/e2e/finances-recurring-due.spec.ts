import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(120_000)
// Recording goes through the real insert with the recurring link and RLS:
// once recorded or skipped, the date must stay out of Due after a reload.
test('records one due recurring item and skips another, from Home to Transactions', async ({ page }) => {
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
  for (const name of ['Rent', 'Gym']) {
    await form.getByLabel('Name').fill(name)
    await form.getByLabel('Amount').fill('25000')
    await form.getByLabel('Category').selectOption('Food')
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(page.getByRole('listitem', { name })).toBeVisible()
  }

  const main = page.getByRole('navigation', { name: 'Main' })
  await main.getByRole('link', { name: 'Home' }).click()
  const home = page.getByRole('region', { name: 'Due' })
  await expect(home.getByText('2 recurring items to record')).toBeVisible()
  await home.getByRole('link', { name: 'Record or skip' }).click()
  const due = page.getByRole('region', { name: 'Due' })
  await expect(due.getByRole('listitem', { name: 'Rent' })).toContainText('Due today')
  await due.getByRole('button', { name: 'Record Rent' }).click()
  const recorder = due.getByRole('form', { name: 'Record Rent' })
  await recorder.getByLabel('Amount').fill('26000')
  await recorder.getByRole('button', { name: 'Record' }).click()
  await expect(due.getByRole('listitem', { name: 'Rent' })).toBeHidden()
  await expect(page.getByRole('list', { name: 'Transactions' }).getByText('≈ $52.00')).toBeVisible()

  await due.getByRole('button', { name: 'Skip Gym' }).click()
  await expect(due.getByText(/Skipped Gym for/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('list', { name: 'Transactions' }).getByText('≈ $52.00')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Due' })).toBeHidden()
  await main.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('region', { name: 'Money' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Due' })).toBeHidden()
})
