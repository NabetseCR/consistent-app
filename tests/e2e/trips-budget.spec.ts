import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA')

// SPEC acceptance 9: an expense linked to a trip shows in that trip's actual
// spending, converted to the home currency, against the planned budget.
test('a yen expense linked to a trip counts in its budget in the home currency', async ({ page }) => {
  // The local database keeps earlier runs, so the name must be unique.
  const name = `Japan ${Date.now()}`
  await signInAsOwner(page)
  const main = page.getByRole('navigation', { name: 'Main' })
  await main.getByRole('link', { name: 'Finances' }).click()
  await page.getByRole('navigation', { name: 'Finances' }).getByRole('link', { name: 'Setup' }).click()
  const starter = page.getByRole('button', { name: 'Use 50/30/20' })
  await expect(starter.or(page.getByRole('region', { name: 'Needs' }))).toBeVisible()
  if (await starter.isVisible()) await starter.click()
  await expect(page.getByRole('region', { name: 'Needs' }).getByText('Food')).toBeVisible()

  // 1 USD = 150 JPY, stored as 1 JPY = 0.006667 USD. An earlier run may have added it today.
  const rates = page.getByRole('region', { name: 'Exchange rates' })
  await rates.getByLabel('Rate', { exact: true }).fill('150')
  await rates.getByLabel('Rate currency').fill('JPY')
  await rates.getByRole('button', { name: 'Add rate' }).click()
  await expect(rates.getByText('1 USD ≈ 149.99 JPY').first()).toBeVisible()

  await main.getByRole('link', { name: 'Trips' }).click()
  const newTrip = page.getByRole('form', { name: 'New trip' })
  await newTrip.getByLabel('Trip name').fill(name)
  await newTrip.getByLabel('Destinations').fill('Tokyo')
  await newTrip.getByLabel('Starts').fill(iso(30))
  await newTrip.getByLabel('Ends').fill(iso(33))
  await newTrip.getByLabel('Local currency').selectOption('JPY')
  await newTrip.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
  const tripUrl = page.url()

  const budget = page.getByRole('region', { name: 'Budget' })
  const addLine = budget.getByRole('form', { name: 'Add to budget' })
  await addLine.getByLabel('Category').selectOption('Food')
  await addLine.getByLabel('Planned amount').fill('300')
  await addLine.getByRole('button', { name: 'Add' }).click()
  await expect(budget.getByText('$0.00 spent of $300.00 planned')).toBeVisible()

  await main.getByRole('link', { name: 'Finances' }).click()
  await page.getByRole('navigation', { name: 'Finances' }).getByRole('link', { name: 'Transactions' }).click()
  const form = page.getByRole('form', { name: 'Log a transaction' })
  await form.getByLabel('Amount').fill('3,000')
  await form.getByLabel('Currency').selectOption('JPY')
  await form.getByLabel('Category').selectOption('Food')
  await form.getByLabel('Trip').selectOption(name)
  await form.getByRole('button', { name: 'Log' }).click()
  await expect(page.getByRole('list', { name: 'Transactions' }).getByText(`Trip: ${name}`)).toBeVisible()

  // ¥3,000 × 0.006667 = $20.00, converted by Postgres (amount_base) and summed by trip_budget.
  await page.goto(tripUrl)
  await expect(budget.getByText('$20.00 spent of $300.00 planned')).toBeVisible()
  await expect(budget.getByRole('meter', { name: 'Food' })).toHaveAttribute('aria-valuetext', '$20.00 of $300.00')
})
