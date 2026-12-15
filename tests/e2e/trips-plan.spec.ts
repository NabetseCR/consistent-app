import { expect, test, type Page } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA')

async function createTrip(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trips' }).click()
  const form = page.getByRole('form', { name: 'New trip' })
  await form.getByLabel('Trip name').fill(name)
  await form.getByLabel('Destinations').fill('Lisbon, Porto')
  await form.getByLabel('Starts').fill(iso(40))
  await form.getByLabel('Ends').fill(iso(43))
  await form.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
}

// SPEC acceptance 8: a trip with dates, two itinerary days, a booking and a
// packing list copied from a template; packed items survive a reload.
test('owner plans a trip with itinerary, a booking and a packing template', async ({ page }) => {
  // The local database keeps earlier runs, so names must be unique.
  const stamp = Date.now()
  const template = `Weekend ${stamp}`
  await signInAsOwner(page)
  const packing = page.getByRole('region', { name: 'Packing' })

  // A template comes from saving an earlier trip's list.
  await createTrip(page, `Template source ${stamp}`)
  const addItem = packing.getByRole('form', { name: 'Add to packing list' })
  for (const item of ['Passport', 'Charger', 'Rain jacket']) {
    await addItem.getByLabel('Item').fill(item)
    await addItem.getByRole('button', { name: 'Add' }).click()
    await expect(packing.getByRole('checkbox', { name: item })).toBeVisible()
  }
  const save = packing.getByRole('form', { name: 'Save as template' })
  await save.getByLabel('Template name').fill(template)
  await save.getByRole('button', { name: 'Save' }).click()
  await expect(packing.getByRole('status')).toHaveText(`Saved “${template}” as a template.`)

  const name = `Portugal ${stamp}`
  await createTrip(page, name)

  const item = page.getByRole('form', { name: 'New itinerary item' })
  await item.getByLabel('What').fill('Tram 28')
  await item.getByRole('button', { name: 'Add to itinerary' }).click()
  await expect(page.getByRole('list', { name: /^Day 1,/ })).toContainText('Tram 28')
  await item.getByLabel('Day').selectOption(iso(42))
  await item.getByLabel('What').fill('Port tasting')
  await item.getByRole('button', { name: 'Add to itinerary' }).click()
  await expect(page.getByRole('list', { name: /^Day 3,/ })).toContainText('Port tasting')

  const bookings = page.getByRole('region', { name: 'Bookings' })
  const booking = bookings.getByRole('form', { name: 'New booking' })
  await booking.getByLabel('Type').selectOption('Lodging')
  await booking.getByLabel('With').fill('Casa Alfama')
  await booking.getByLabel('Confirmation code (optional)').fill('LX42')
  await booking.getByLabel('Link (optional)').fill('https://example.com/booking/LX42')
  await booking.getByRole('button', { name: 'Add booking' }).click()
  await expect(bookings.getByRole('list', { name: 'Bookings' })).toContainText('Lodging · Casa Alfama')

  const copy = packing.getByRole('form', { name: 'Copy a template' })
  await copy.getByLabel('Template').selectOption(template)
  await copy.getByRole('button', { name: 'Copy' }).click()
  await expect(packing.getByRole('status')).toHaveText(`Added 3 items from ${template}.`)
  await packing.getByRole('checkbox', { name: 'Passport' }).check()
  await expect(packing.getByText('1 of 3 packed')).toBeVisible()

  // Everything came back from the database.
  await page.reload()
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
  await expect(packing.getByRole('checkbox', { name: 'Passport' })).toBeChecked()
  await expect(packing.getByRole('checkbox', { name: 'Charger' })).not.toBeChecked()
  await expect(bookings.getByRole('link', { name: 'Open booking' })).toHaveAttribute('href', 'https://example.com/booking/LX42')
  await expect(bookings).toContainText('Code LX42')
  await expect(page.getByRole('list', { name: /^Day 3,/ })).toContainText('Port tasting')
})
