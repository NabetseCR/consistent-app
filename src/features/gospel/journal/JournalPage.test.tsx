import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { JournalEntry, JournalFilter, JournalRepo, NewJournalEntry } from '../data/journal-repo'
import { JournalPage } from './JournalPage'

function fakes(seed: Omit<JournalEntry, 'id'>[] = []) {
  let entries: JournalEntry[] = seed.map((e) => ({ id: crypto.randomUUID(), ...e }))
  const added: NewJournalEntry[] = []
  const searches: JournalFilter[] = []
  const repo: JournalRepo = {
    // The real search is Postgres full text (stemmed); a word match is enough here.
    search: async (filter) => {
      searches.push(filter)
      return entries.filter(
        (e) => (!filter.text || e.body.toLowerCase().includes(filter.text.toLowerCase())) && (!filter.tag || e.tags.includes(filter.tag)),
      )
    },
    tags: async () => [...new Set(entries.flatMap((e) => e.tags))].sort(),
    add: async (e) => {
      added.push(e)
      entries = [{ id: crypto.randomUUID(), ...e }, ...entries]
    },
    remove: async (id) => {
      entries = entries.filter((e) => e.id !== id)
    },
  }
  return { repo, added, searches }
}

const seed = [
  { written_on: '2026-12-13', body: 'Faith is not a perfect knowledge of things.', tags: ['faith', 'prayer'] },
  { written_on: '2026-12-12', body: 'Grateful for answered prayers.', tags: ['gratitude'] },
]

async function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <JournalPage repo={f.repo} today="2026-12-14" />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'New journal entry' })
  return f
}

const list = () => screen.findByRole('list', { name: 'Journal entries' })

describe('JournalPage', () => {
  it('writes an entry with tags', async () => {
    const { added } = await renderPage()
    expect(await screen.findByText('No journal entries yet.')).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'New journal entry' })
    await userEvent.type(within(form).getByLabelText('Entry'), 'The Lord is my shepherd.')
    await userEvent.type(within(form).getByLabelText('Tags (comma separated)'), '#Psalms, Trust')
    await userEvent.click(within(form).getByRole('button', { name: 'Save entry' }))
    expect(added).toEqual([{ written_on: '2026-12-14', body: 'The Lord is my shepherd.', tags: ['psalms', 'trust'] }])
    expect(within(await list()).getByText('The Lord is my shepherd.')).toBeInTheDocument()
    expect(within(form).getByLabelText('Entry')).toHaveValue('')
  })

  it('refuses an empty entry', async () => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'New journal entry' })
    await userEvent.click(within(form).getByRole('button', { name: 'Save entry' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Write something first.')
    expect(added).toHaveLength(0)
  })

  it('SPEC #18: finds entries by a word', async () => {
    const { searches } = await renderPage(fakes(seed))
    const search = screen.getByRole('search')
    await userEvent.type(within(search).getByLabelText('Search journal'), 'knowledge')
    await userEvent.click(within(search).getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('1 entry matches.')).toBeInTheDocument()
    expect(within(await list()).queryByText('Grateful for answered prayers.')).not.toBeInTheDocument()
    expect(searches.at(-1)).toEqual({ text: 'knowledge', tag: null })
  })

  it('SPEC #18: finds entries by tag, and clears the filter', async () => {
    await renderPage(fakes(seed))
    const tags = await screen.findByRole('group', { name: 'Filter by tag' })
    await userEvent.click(within(tags).getByRole('button', { name: '#gratitude' }))
    expect(within(tags).getByRole('button', { name: '#gratitude' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('1 entry matches.')).toBeInTheDocument()
    expect(within(await list()).getByText('Grateful for answered prayers.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(await within(await list()).findByText('Faith is not a perfect knowledge of things.')).toBeInTheDocument()
  })

  it('says when nothing matches', async () => {
    await renderPage(fakes(seed))
    const search = screen.getByRole('search')
    await userEvent.type(within(search).getByLabelText('Search journal'), 'zebra')
    await userEvent.click(within(search).getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('No entries match.')).toBeInTheDocument()
  })

  it('deletes an entry after confirming', async () => {
    await renderPage(fakes([seed[1]!]))
    await userEvent.click(within(await list()).getByRole('button', { name: 'Delete entry from 2026-12-12' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(await screen.findByText('No journal entries yet.')).toBeInTheDocument()
  })
})
