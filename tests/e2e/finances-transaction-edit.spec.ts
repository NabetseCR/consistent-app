import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

// Editing goes through the real update + RLS: the change must survive a reload,
// and the generated base amount must follow the new amount at the kept rate.
test('edits a logged expense in its row, and the change persists', async ({ page }) => {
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

  await finances.getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  const list = page.getByRole('list', { name: 'Transactions' })
  await form.getByLabel('Amount').fill('12,500')
  await form.getByLabel('Currency').selectOption('CRC')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(list.getByText('≈ $25.00')).toBeVisible()

  await list.getByRole('button', { name: /^Edit Food/ }).click()
  const editor = list.getByRole('form', { name: 'Edit transaction' })
  await expect(editor.getByText(/Keeps the rate it was logged with: 1 USD ≈ 500 CRC/)).toBeVisible()
  await editor.getByLabel('Amount').fill('10000')
  await editor.getByLabel('Note').fill('groceries')
  await editor.getByRole('button', { name: 'Save' }).click()

  await expect(editor).toBeHidden()
  await expect(list.getByText('≈ $20.00')).toBeVisible()
  await page.reload()
  await expect(list.getByText('≈ $20.00')).toBeVisible()
  await expect(list.getByText('groceries')).toBeVisible()
})
