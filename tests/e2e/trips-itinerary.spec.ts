import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA')

test('owner creates a trip with itinerary items on two days and confirms it', async ({ page }) => {
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trips' }).click()

  const form = page.getByRole('form', { name: 'New trip' })
  await form.getByLabel('Trip name').fill('Japan')
  await form.getByLabel('Destinations').fill('Tokyo, Kyoto')
  await form.getByLabel('Starts').fill(iso(30))
  await form.getByLabel('Ends').fill(iso(32))
  await form.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Japan' })).toBeVisible()
  await expect(page.getByText('Planning')).toBeVisible()

  const item = page.getByRole('form', { name: 'New itinerary item' })
  await item.getByLabel('Time (optional)').fill('09:00')
  await item.getByLabel('What').fill('Land at Narita')
  await item.getByRole('button', { name: 'Add to itinerary' }).click()
  await expect(page.getByRole('list', { name: /^Day 1,/ })).toContainText('Land at Narita')
  await item.getByLabel('Day').selectOption(iso(31))
  await item.getByLabel('What').fill('Fushimi Inari')
  await item.getByLabel('Where (optional)').fill('Kyoto')
  await item.getByRole('button', { name: 'Add to itinerary' }).click()
  await expect(page.getByRole('list', { name: /^Day 2,/ })).toContainText('Fushimi Inari')

  await page.getByRole('button', { name: 'Mark as confirmed' }).click()
  await expect(page.getByText('In 30 days')).toBeVisible()

  // Everything above came back from the database after a reload.
  await page.reload()
  await expect(page.getByRole('list', { name: /^Day 1,/ })).toContainText('Land at Narita')
  await expect(page.getByRole('list', { name: /^Day 2,/ })).toContainText('Fushimi Inari')
  await expect(page.getByText('Upcoming')).toBeVisible()

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trips' }).click()
  const trips = page.getByRole('list', { name: 'Trips' })
  await expect(trips.getByRole('listitem').filter({ hasText: 'Japan' })).toContainText('In 30 days')
})
