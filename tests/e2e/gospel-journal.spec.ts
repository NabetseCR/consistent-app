import { expect, test } from '@playwright/test'
import { signInAsOwner } from './sign-in'

test.setTimeout(60_000)

test('owner writes journal entries and finds them by word and by tag', async ({ page }) => {
  const word = `kiwi${Date.now()}` // unique: the local database keeps earlier runs
  const tag = `run-${Date.now()}`
  await signInAsOwner(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gospel' }).click()
  await page.getByRole('navigation', { name: 'Gospel' }).getByRole('link', { name: 'Journal' }).click()

  const form = page.getByRole('form', { name: 'New journal entry' })
  const entries: [body: string, tags: string][] = [[`Answered prayers ${word}`, `${tag}, prayer`], ['Faith grows by hearing the word.', tag]]
  for (const [body, tags] of entries) {
    await form.getByLabel('Entry').fill(body)
    await form.getByLabel('Tags (comma separated)').fill(tags)
    await form.getByRole('button', { name: 'Save entry' }).click()
    await expect(form.getByLabel('Entry')).toHaveValue('')
  }

  // SPEC #18 against Postgres full text: "prayer" also finds "prayers" (stemming).
  const search = page.getByRole('search')
  await search.getByLabel('Search journal').fill(`${word} prayer`)
  await search.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByText('1 entry matches.')).toBeVisible()

  await page.getByRole('button', { name: 'Clear search' }).click()
  await page.getByRole('group', { name: 'Filter by tag' }).getByRole('button', { name: `#${tag}` }).click()
  await expect(page.getByText('2 entries match.')).toBeVisible()
})
