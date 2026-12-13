import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

test('owner applies a bucket template and adds a category that persists', async ({ page }) => {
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
})
