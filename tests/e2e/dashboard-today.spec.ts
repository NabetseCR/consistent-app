import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(90_000)

// The dashboard's Today card: a dose and a habit are done from Home, and an
// appointment within 7 days shows there (SPEC 2.1, acceptance 13's dashboard half).
test('owner takes a dose, checks a habit and sees this week’s appointment on Home', async ({ page }) => {
  const stamp = Date.now() // unique names: the local database may keep earlier runs
  const med = `Med ${stamp}`
  const habit = `Stretch ${stamp}`
  const provider = `Dr. ${stamp}`
  await signInAsOwner(page)
  const main = page.getByRole('navigation', { name: 'Main' })
  await main.getByRole('link', { name: 'Health' }).click()

  const newHabit = page.getByRole('form', { name: 'New habit' })
  await newHabit.getByLabel('Habit name').fill(habit)
  await newHabit.getByRole('button', { name: 'Add habit' }).click()
  await expect(page.getByRole('listitem', { name: habit })).toBeVisible()

  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Care' }).click()
  const newMed = page.getByRole('form', { name: 'New medication' })
  await newMed.getByLabel('Medication name').fill(med)
  await newMed.getByLabel('Dose').fill('1 tablet')
  await newMed.getByLabel('Time').fill('00:01')
  await newMed.getByRole('button', { name: 'Add time' }).click()
  await newMed.getByRole('button', { name: 'Add medication' }).click()
  await expect(page.getByRole('listitem', { name: `${med} at 00:01` })).toBeVisible()

  const appt = page.getByRole('form', { name: 'New appointment' })
  await appt.getByLabel('Provider').fill(provider)
  await appt.getByLabel('Date').fill(new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('en-CA'))
  await appt.getByLabel('Time').fill('10:15')
  await appt.getByRole('button', { name: 'Add appointment' }).click()
  await expect(page.getByRole('list', { name: 'Upcoming appointments' })).toContainText(provider)

  await main.getByRole('link', { name: 'Home' }).click()
  const today = page.getByRole('region', { name: 'Today' })
  await expect(today.getByRole('list', { name: 'Appointments this week' })).toContainText(`10:15 · ${provider}`)
  await today.getByRole('listitem', { name: `${med} at 00:01` }).getByRole('button', { name: 'Taken' }).click()
  await expect(today.getByRole('listitem', { name: `${med} at 00:01` })).toHaveCount(0)
  await today.getByRole('checkbox', { name: `${habit} done today` }).check()
  await expect(today.getByRole('listitem', { name: habit })).toHaveCount(0)

  // Saved: the Health pages read the same rows.
  await main.getByRole('link', { name: 'Health' }).click()
  await expect(page.getByRole('listitem', { name: habit }).getByRole('checkbox')).toBeChecked()
  await page.getByRole('navigation', { name: 'Health' }).getByRole('link', { name: 'Care' }).click()
  await expect(page.getByRole('listitem', { name: `${med} at 00:01` }).getByText('Taken')).toBeVisible()
})
