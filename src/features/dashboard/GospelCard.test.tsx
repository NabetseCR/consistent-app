import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Plan, PlansRepo } from '@/features/gospel/data/plans-repo'
import type { StudyMonth, StudyRepo } from '@/features/gospel/data/study-repo'
import { GospelCard } from './GospelCard'

const study = (month: Partial<StudyMonth> = {}, asked: string[] = []) =>
  ({
    loadMonth: async (m: string) => {
      asked.push(m)
      return { entries: [], streak: { today: '2026-12-15', current_streak: 0, longest_streak: 0 }, ...month }
    },
  }) as unknown as StudyRepo

function plansRepo(plans: Plan[]) {
  const done: string[] = []
  const repo = {
    load: async () => structuredClone(plans),
    setDone: async (itemId: string) => {
      done.push(itemId)
      for (const p of plans) {
        const item = p.items.find((i) => i.id === itemId)
        if (!item) continue
        item.done = true
        p.done += 1
        p.next_position = p.items.find((i) => !i.done)?.position ?? null
      }
    },
  } as unknown as PlansRepo
  return { repo, done }
}

const markPlan: Plan = {
  id: 'p-mark', name: 'Mark', total: 3, done: 1, pct: '33.33', next_position: 2,
  items: [
    { id: 'i-1', position: 1, book_code: 'MRK', chapter: 1, done: true },
    { id: 'i-2', position: 2, book_code: 'MRK', chapter: 2, done: false },
    { id: 'i-3', position: 3, book_code: 'MRK', chapter: 3, done: false },
  ],
}

async function renderCard(studyRepo: StudyRepo, plans: PlansRepo) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <GospelCard study={studyRepo} plans={plans} today="2026-12-15" deviceTimezone="UTC" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const region = await screen.findByRole('region', { name: 'Gospel' })
  await within(region).findByText(/streak/i)
  return region
}

describe('GospelCard', () => {
  it('shows the current and longest streak, and nudges when today is not studied yet', async () => {
    const asked: string[] = []
    const region = await renderCard(study({ streak: { today: '2026-12-15', current_streak: 4, longest_streak: 12 } }, asked), plansRepo([]).repo)
    expect(asked).toEqual(['2026-12'])
    expect(region).toHaveTextContent('4-day study streak · longest 12')
    expect(region).toHaveTextContent('Not studied yet today.')
  })

  it('says when today is studied', async () => {
    const entry = { id: 's-1', studied_on: '2026-12-15', book_code: 'JHN', chapter: 1, verses: null, minutes: 10, notes: null }
    const region = await renderCard(study({ entries: [entry], streak: { today: '2026-12-15', current_streak: 1, longest_streak: 1 } }), plansRepo([]).repo)
    expect(region).toHaveTextContent('1-day study streak · longest 1')
    expect(region).toHaveTextContent('Studied today.')
  })

  it('shows each plan’s next reading and marks it done from Home', async () => {
    const { repo, done } = plansRepo([structuredClone(markPlan)])
    const region = await renderCard(study(), repo)
    const list = await within(region).findByRole('list', { name: 'Today’s readings' })
    const item = within(list).getByRole('listitem', { name: 'Mark' })
    expect(item).toHaveTextContent('Mark 2')
    expect(item).toHaveTextContent('1 of 3')
    await userEvent.click(within(item).getByRole('button', { name: 'Mark Mark 2 done' }))
    expect(done).toEqual(['i-2'])
    expect(await within(list).findByText('Mark 3')).toBeInTheDocument()
    expect(item).toHaveTextContent('2 of 3')
  })

  it('leaves finished plans out, and says when there is no plan to read', async () => {
    const finished = { ...structuredClone(markPlan), done: 3, next_position: null }
    const region = await renderCard(study(), plansRepo([finished]).repo)
    expect(await within(region).findByText('No reading plan for today.')).toBeInTheDocument()
    expect(within(region).getByRole('link', { name: 'Plans' })).toHaveAttribute('href', '/gospel/plans')
  })
})
