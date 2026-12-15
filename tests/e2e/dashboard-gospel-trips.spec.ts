import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA')

// SPEC acceptance 17's dashboard half (today's next reading appears on Home),
// plus the study streak and the next confirmed trip's countdown.
test('Home shows the streak, today’s reading (done from Home) and the next trip', async ({ page }) => {
  const stamp = Date.now() // unique names: the local database may keep earlier runs
  const plan = `John ${stamp}`
  const trip = `Lisbon ${stamp}`
  await signInAsOwner(page)
  const main = page.getByRole('navigation', { name: 'Main' })

  await main.getByRole('link', { name: 'Gospel' }).click()
  const study = page.getByRole('form', { name: 'Log study' })
  await study.getByLabel('Book').selectOption('John')
  await study.getByLabel('Chapter').selectOption('1')
  await study.getByRole('button', { name: 'Log study' }).click()
  await expect(page.getByRole('list', { name: 'Study entries' }).getByText('John 1').first()).toBeVisible()

  await page.getByRole('navigation', { name: 'Gospel' }).getByRole('link', { name: 'Plans' }).click()
  const newPlan = page.getByRole('form', { name: 'New plan' })
  await newPlan.getByLabel('Plan name').fill(plan)
  await newPlan.getByLabel('Book').selectOption('John')
  await newPlan.getByLabel('To chapter').selectOption('3')
  await newPlan.getByRole('button', { name: 'Create plan' }).click()
  await expect(page.getByRole('listitem', { name: plan })).toContainText('Next: John 1')

  await main.getByRole('link', { name: 'Trips' }).click()
  const newTrip = page.getByRole('form', { name: 'New trip' })
  await newTrip.getByLabel('Trip name').fill(trip)
  await newTrip.getByLabel('Destinations').fill('Lisbon')
  await newTrip.getByLabel('Starts').fill(iso(12))
  await newTrip.getByLabel('Ends').fill(iso(15))
  await newTrip.getByRole('button', { name: 'Create trip' }).click()
  await page.getByRole('button', { name: 'Mark as confirmed' }).click()
  await expect(page.getByText('In 12 days')).toBeVisible()

  await main.getByRole('link', { name: 'Home' }).click()
  const gospel = page.getByRole('region', { name: 'Gospel' })
  await expect(gospel).toContainText('1-day study streak')
  await expect(gospel).toContainText('Studied today.')
  const reading = gospel.getByRole('listitem', { name: plan })
  await expect(reading).toContainText('John 1')
  await reading.getByRole('button', { name: 'Mark John 1 done' }).click()
  await expect(reading).toContainText('John 2')
  await expect(reading).toContainText('1 of 3')

  const next = page.getByRole('region', { name: 'Next trip' })
  await expect(next.getByRole('link', { name: trip })).toBeVisible()
  await expect(next).toContainText('In 12 days')

  // Done from Home, saved: the Plans screen reads the same row.
  await main.getByRole('link', { name: 'Gospel' }).click()
  await page.getByRole('navigation', { name: 'Gospel' }).getByRole('link', { name: 'Plans' }).click()
  await expect(page.getByRole('listitem', { name: plan })).toContainText('Next: John 2')
})
