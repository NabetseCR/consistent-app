import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { monthBounds } from '@/lib/month'
import type { NewStudyEntry, Streak, StudyEntry, StudyRepo } from '../data/study-repo'
import { StudyPage } from './StudyPage'

const entry = (over: Partial<StudyEntry>): StudyEntry => ({
  id: crypto.randomUUID(), studied_on: '2026-12-13', book_code: 'JHN', chapter: 1, verses: null, minutes: null, notes: null, ...over,
})

function fakes(entries: StudyEntry[] = [], streak: Streak = { today: '2026-12-13', current_streak: 0, longest_streak: 0 }) {
  const calls: { month: string; tz: string | undefined }[] = []
  const added: NewStudyEntry[] = []
  const repo: StudyRepo = {
    loadMonth: async (month, tz) => {
      calls.push({ month, tz })
      const { from, to } = monthBounds(month)
      return { entries: entries.filter((e) => e.studied_on >= from && e.studied_on < to), streak }
    },
    add: async (e) => {
      added.push(e)
      entries.unshift(entry(e))
    },
    remove: async (id) => {
      entries.splice(entries.findIndex((e) => e.id === id), 1)
    },
  }
  return { repo, calls, added }
}

async function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StudyPage repo={f.repo} today="2026-12-13" deviceTimezone="America/Costa_Rica" />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'Log study' })
  return f
}

describe('StudyPage', () => {
  it('shows the current and longest streak and marks study days on the calendar', async () => {
    await renderPage(fakes(
      ['2026-12-11', '2026-12-12', '2026-12-13'].map((d) => entry({ studied_on: d })),
      { today: '2026-12-13', current_streak: 3, longest_streak: 5 },
    ))
    expect(screen.getByText('Current streak').nextElementSibling).toHaveTextContent('3 days')
    expect(screen.getByText('Longest streak').nextElementSibling).toHaveTextContent('5 days')
    const calendar = screen.getByRole('table', { name: 'Study days in December 2026' })
    expect(within(calendar).getByLabelText('December 13, studied, today')).toBeInTheDocument()
    expect(within(calendar).getByLabelText('December 10, no study')).toBeInTheDocument()
  })

  it('says "1 day", not "1 days"', async () => {
    await renderPage(fakes([], { today: '2026-12-13', current_streak: 1, longest_streak: 1 }))
    expect(screen.getByText('Current streak').nextElementSibling).toHaveTextContent(/^1 day$/)
  })

  it("loads with the device's time zone, so the profile can adopt it", async () => {
    const { calls } = await renderPage()
    expect(calls[0]).toEqual({ month: '2026-12', tz: 'America/Costa_Rica' })
  })

  it('logs a study entry with a reference, minutes and notes', async () => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'Log study' })
    await userEvent.selectOptions(within(form).getByLabelText('Book'), 'John')
    await userEvent.selectOptions(within(form).getByLabelText('Chapter'), '3')
    await userEvent.type(within(form).getByLabelText('Verses (optional)'), '16')
    await userEvent.type(within(form).getByLabelText('Minutes (optional)'), '20')
    await userEvent.type(within(form).getByLabelText('Notes (optional)'), 'God so loved the world.')
    await userEvent.click(within(form).getByRole('button', { name: 'Log study' }))
    expect(added).toEqual([
      { studied_on: '2026-12-13', book_code: 'JHN', chapter: 3, verses: '16', minutes: 20, notes: 'God so loved the world.' },
    ])
    const list = await screen.findByRole('list', { name: 'Study entries' })
    expect(within(list).getByText('John 3:16')).toBeInTheDocument()
    expect(within(list).getByText('20 min')).toBeInTheDocument()
  })

  it('offers only the chapters the book has', async () => {
    await renderPage()
    const form = screen.getByRole('form', { name: 'Log study' })
    await userEvent.selectOptions(within(form).getByLabelText('Book'), 'Jude')
    expect(within(within(form).getByLabelText('Chapter')).getAllByRole('option').map((o) => o.textContent)).toEqual(['1'])
  })

  it.each([
    ['Verses (optional)', 'sixteen', 'Verses look like 16, 1-5 or 1-5, 9.'],
    ['Minutes (optional)', '0', 'Minutes must be a whole number from 1 to 1440.'],
  ])('rejects %s %j', async (label, value, message) => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'Log study' })
    await userEvent.type(within(form).getByLabelText(label), value)
    await userEvent.click(within(form).getByRole('button', { name: 'Log study' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('moves between months and deletes after confirming', async () => {
    await renderPage(fakes([entry({ book_code: 'PSA', chapter: 23 })]))
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(await screen.findByText('No study logged in November 2026.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Psalms 23' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(await screen.findByText('No study logged in December 2026.')).toBeInTheDocument()
  })
})
