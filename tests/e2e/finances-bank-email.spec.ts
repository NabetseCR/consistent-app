import { expect, test, type Page } from '@playwright/test'
import { adminClient, localStack } from '../integration/local-stack'
import { ownerEmail, signInAsOwner } from './sign-in'

test.setTimeout(120_000)

/** What the bank-email function records for one (invented) email. */
async function bankSays(id: string, merchant: string, amount: string, last4: string) {
  const { data, error } = await adminClient(localStack()).rpc('record_bank_email', {
    p_owner_email: ownerEmail(), p_message_id: id, p_received_at: new Date().toISOString(), p_sender: 'alerts@bank.test', p_subject: 'Aviso',
    p_status: 'read', p_kind: 'expense', p_amount: amount, p_currency: 'USD', p_merchant: merchant,
    p_occurred_on: new Date().toLocaleDateString('en-CA'), p_card_last4: last4, p_action_url: null, p_auto: true,
  })
  if (error) throw error
  return (data as { result: string }[])[0]?.result
}
const finances = (page: Page) => page.getByRole('navigation', { name: 'Finances' })

test('a purchase logs itself, its store is sorted once, and Claude’s reply shows in Insights', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Finances' }).click()
  await finances(page).getByRole('link', { name: 'Setup' }).click()
  await page.getByRole('button', { name: 'Use 50/30/20' }).click()
  await expect(page.getByRole('region', { name: 'Needs' }).getByText('Food')).toBeVisible()
  const accounts = page.getByRole('region', { name: 'Accounts' })
  await accounts.getByLabel('Account name').fill('Dollars')
  await accounts.getByLabel('Currency').selectOption('USD')
  await accounts.getByRole('button', { name: 'Add account' }).click()
  await accounts.getByRole('button', { name: 'Bank emails of Dollars' }).click()
  await accounts.getByLabel('Last 4 digits').fill('1234')
  await accounts.getByLabel('Received SINPE Móvil arrives here').check()
  await accounts.getByRole('button', { name: 'Save' }).click()
  await expect(accounts.getByText('Bank emails: ••1234, SINPE Móvil')).toBeVisible()

  expect(await bankSays('e2e-1', 'TIENDA EJEMPLO #1', '12.50', '1234')).toBe('unsorted')
  await page.goto('/')
  const home = page.getByRole('region', { name: 'From your bank' })
  await expect(home.getByText('1 transaction needs a category')).toBeVisible()
  await home.getByRole('link', { name: 'Review' }).click()
  const bank = page.getByRole('region', { name: 'From your bank' })
  await bank.getByLabel('Category for TIENDA EJEMPLO #1').selectOption('Food')
  await expect(bank.getByText('Next time it goes to Food by itself.', { exact: false })).toBeVisible()

  expect(await bankSays('e2e-2', 'TIENDA EJEMPLO #2', '7.25', '1234')).toBe('logged')
  await page.reload()
  const list = page.getByRole('list', { name: 'Transactions' })
  await expect(list.getByText('$7.25').first()).toBeVisible()
  await expect(list.getByText('$12.50').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'From your bank' })).toBeHidden()

  await finances(page).getByRole('link', { name: 'Insights' }).click()
  const analysis = page.getByRole('region', { name: 'Smart analysis' })
  await analysis.getByRole('button', { name: 'Paste reply' }).click()
  await analysis.getByLabel('Claude’s reply').fill(JSON.stringify({
    status: 'watch', headline: 'Food leads this month', summary: 'Two purchases so far.', wins: [], concerns: [], actions: [{ title: 'Set a Food budget', why: '' }],
  }))
  await analysis.getByRole('button', { name: 'Show analysis' }).click()
  await expect(analysis.getByText('Food leads this month')).toBeVisible()
  await page.reload()
  await expect(analysis.getByText('Set a Food budget')).toBeVisible()
})
