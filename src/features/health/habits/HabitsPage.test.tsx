import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { HabitsRepo, HabitToday, NewHabit } from '../data/habits-repo'
import { HabitsPage } from './HabitsPage'

const today = '2026-12-14'

/** In-memory repo mirroring habit_today / habit_days / habit_stats. */
function fakes(seed: (NewHabit & { count?: number; days?: Record<string, number> })[] = []) {
  let habits = seed.map((h) => ({ id: crypto.randomUUID(), ...h, days: { ...h.days, [today]: h.count ?? 0 } as Record<string, number> }))
  const added: NewHabit[] = []
  const counts: { day: string; count: number }[] = []
  const repo: HabitsRepo = {
    loadToday: async () =>
      habits.map((h): HabitToday => {
        const tracked = Object.keys(h.days).length
        const complete = Object.values(h.days).filter((c) => c >= h.goal).length
        return {
          habit_id: h.id, name: h.name, kind: h.kind, goal: h.goal, today, count: h.days[today] ?? 0,
          complete: (h.days[today] ?? 0) >= h.goal, days_tracked: tracked, days_complete: complete,
          rate: ((complete * 100) / tracked).toFixed(2),
        }
      }),
    completeDays: async (habitId, month) =>
      Object.entries(habits.find((h) => h.id === habitId)?.days ?? {})
        .filter(([d, c]) => d.startsWith(month) && c >= (habits.find((h) => h.id === habitId)?.goal ?? 1))
        .map(([d]) => d),
    setCount: async (habitId, day, count) => {
      counts.push({ day, count })
      const h = habits.find((x) => x.id === habitId)
      if (h) h.days[day] = count
    },
    add: async (habit) => {
      added.push(habit)
      habits.push({ id: crypto.randomUUID(), ...habit, days: { [today]: 0 } as Record<string, number> })
    },
    archive: async (id) => {
      habits = habits.filter((h) => h.id !== id)
    },
  }
  return { repo, added, counts }
}

async function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HabitsPage repo={f.repo} />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'New habit' })
  return f
}

const row = (name: string) => screen.findByRole('listitem', { name })

describe('HabitsPage', () => {
  it('offers the three starter habits when there are none', async () => {
    const { added } = await renderPage()
    expect(await screen.findByText('No habits yet.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add starter habits' }))
    expect(added).toEqual([
      { name: 'Water', kind: 'count', goal: 8 },
      { name: 'Exercise', kind: 'check', goal: 1 },
      { name: 'Read scriptures', kind: 'check', goal: 1 },
    ])
    expect(await row('Water')).toHaveTextContent('0 / 8')
  })

  it('SPEC #11: the 8th glass completes a count habit for today', async () => {
    const { counts } = await renderPage(fakes([{ name: 'Water', kind: 'count', goal: 8, count: 7 }]))
    const water = await row('Water')
    expect(water).toHaveTextContent('7 / 8')
    expect(within(water).queryByText('Complete')).not.toBeInTheDocument()
    await userEvent.click(within(water).getByRole('button', { name: 'Add one to Water' }))
    expect(counts).toEqual([{ day: today, count: 8 }])
    expect(await within(water).findByText('Complete')).toBeInTheDocument()
    await userEvent.click(within(water).getByRole('button', { name: 'Remove one from Water' }))
    expect(await within(water).findByText('7 / 8')).toBeInTheDocument()
  })

  it('checks a yes/no habit in and out', async () => {
    const { counts } = await renderPage(fakes([{ name: 'Read scriptures', kind: 'check', goal: 1 }]))
    const box = within(await row('Read scriptures')).getByRole('checkbox', { name: 'Read scriptures done today' })
    await userEvent.click(box)
    expect(await within(await row('Read scriptures')).findByText('Complete')).toBeInTheDocument()
    await userEvent.click(within(await row('Read scriptures')).getByRole('checkbox', { name: 'Read scriptures done today' }))
    expect(counts.map((c) => c.count)).toEqual([1, 0])
  })

  it('shows a tap at once and counts quick taps from the shown value, not a stale one', async () => {
    const f = fakes([{ name: 'Water', kind: 'count', goal: 8, count: 6 }, { name: 'Exercise', kind: 'check', goal: 1 }])
    const sent: number[] = []
    f.repo.setCount = (_id, _day, count) => {
      sent.push(count)
      return new Promise(() => {}) // the server never answers during this test
    }
    await renderPage(f)
    const water = await row('Water')
    await userEvent.click(within(water).getByRole('button', { name: 'Add one to Water' }))
    await userEvent.click(within(water).getByRole('button', { name: 'Add one to Water' }))
    expect(water).toHaveTextContent('8 / 8')
    expect(sent).toEqual([7, 8])
    const box = within(await row('Exercise')).getByRole('checkbox', { name: 'Exercise done today' })
    await userEvent.click(box)
    expect(box).toBeChecked()
  })

  it('puts the count back and says so when saving fails', async () => {
    const f = fakes([{ name: 'Water', kind: 'count', goal: 8, count: 2 }])
    f.repo.setCount = () => Promise.reject(new Error('Could not save. Try again.'))
    await renderPage(f)
    const water = await row('Water')
    await userEvent.click(within(water).getByRole('button', { name: 'Add one to Water' }))
    expect(await within(water).findByRole('alert')).toHaveTextContent('Could not save. Try again.')
    expect(water).toHaveTextContent('2 / 8')
  })

  it('SPEC #11: the calendar shows the days a habit was complete, and its rate', async () => {
    await renderPage(fakes([
      { name: 'Exercise', kind: 'check', goal: 1 },
      { name: 'Water', kind: 'count', goal: 8, count: 8, days: { '2026-12-12': 8, '2026-12-13': 3, '2026-12-11': 8 } },
    ]))
    await userEvent.selectOptions(screen.getByLabelText('Calendar for'), 'Water')
    const calendar = await screen.findByRole('table', { name: 'Water completed in December 2026' })
    expect(within(calendar).getByLabelText('December 14, complete, today')).toBeInTheDocument()
    expect(within(calendar).getByLabelText('December 13, not complete')).toBeInTheDocument()
    expect(screen.getByText('Complete on 3 of the last 4 days (75%)')).toBeInTheDocument()
  })

  it('creates a count habit with a goal', async () => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'New habit' })
    await userEvent.type(within(form).getByLabelText('Habit name'), 'Push-ups')
    await userEvent.selectOptions(within(form).getByLabelText('Type'), 'count')
    await userEvent.type(within(form).getByLabelText('Daily goal'), '30')
    await userEvent.click(within(form).getByRole('button', { name: 'Add habit' }))
    expect(added).toEqual([{ name: 'Push-ups', kind: 'count', goal: 30 }])
  })

  it.each([
    [{ name: '', kind: 'check', goal: '' }, 'Give the habit a name.'],
    [{ name: 'Steps', kind: 'count', goal: '0' }, 'The goal must be a whole number from 1 to 1000.'],
  ])('rejects %j', async (input, message) => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'New habit' })
    if (input.name) await userEvent.type(within(form).getByLabelText('Habit name'), input.name)
    await userEvent.selectOptions(within(form).getByLabelText('Type'), input.kind)
    if (input.goal) await userEvent.type(within(form).getByLabelText('Daily goal'), input.goal)
    await userEvent.click(within(form).getByRole('button', { name: 'Add habit' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('archives a habit after confirming', async () => {
    await renderPage(fakes([{ name: 'Water', kind: 'count', goal: 8 }]))
    await userEvent.click(within(await row('Water')).getByRole('button', { name: 'Archive Water' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm archive' }))
    expect(await screen.findByText('No habits yet.')).toBeInTheDocument()
  })
})
