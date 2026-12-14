import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { weekStart } from '@/lib/month'
import type { ExerciseEntry, ExerciseRepo, NewExerciseEntry } from '../data/exercise-repo'
import { ExercisePage } from './ExercisePage'

const today = '2026-12-14' // Monday; its week starts Sunday 13 December

/** In-memory repo whose week sums mirror the exercise_weeks view. */
function fakes(seed: NewExerciseEntry[] = []) {
  let entries: ExerciseEntry[] = seed.map((e) => ({ id: crypto.randomUUID(), ...e }))
  const added: NewExerciseEntry[] = []
  const loads: string[] = []
  const repo: ExerciseRepo = {
    load: async (from) => {
      loads.push(from)
      const recent = entries.filter((e) => e.done_on >= from)
      const weeks = new Map<string, number>()
      for (const e of recent) weeks.set(weekStart(e.done_on), (weeks.get(weekStart(e.done_on)) ?? 0) + e.minutes)
      return { entries: recent, weeks: [...weeks].map(([week_start, minutes]) => ({ week_start, minutes })) }
    },
    add: async (e) => {
      added.push(e)
      entries = [{ id: crypto.randomUUID(), ...e }, ...entries]
    },
    remove: async (id) => {
      entries = entries.filter((e) => e.id !== id)
    },
  }
  return { repo, added, loads }
}

const entry = (done_on: string, minutes: number, kind = 'Running'): NewExerciseEntry => ({ done_on, kind, minutes, intensity: null, notes: null })

async function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExercisePage repo={f.repo} today={today} />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'Log exercise' })
  return f
}

describe('ExercisePage', () => {
  it('SPEC #10: shows minutes for each of the last 8 weeks, sessions in the right week', async () => {
    const { loads } = await renderPage(fakes([entry('2026-12-12', 30), entry('2026-12-13', 45), entry('2026-12-14', 20)]))
    expect(loads).toEqual(['2026-10-25']) // 8 Sunday-first weeks, this one included
    const weeks = within(screen.getByRole('list', { name: 'Minutes per week' })).getAllByRole('listitem')
    expect(weeks).toHaveLength(8)
    expect(weeks[0]).toHaveTextContent('This week65 min')
    expect(weeks[1]).toHaveTextContent('Dec 630 min')
    expect(weeks[7]).toHaveTextContent('Oct 250 min')
  })

  it('logs an exercise session', async () => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'Log exercise' })
    await userEvent.type(within(form).getByLabelText('Type'), 'Cycling')
    await userEvent.type(within(form).getByLabelText('Minutes'), '40')
    await userEvent.selectOptions(within(form).getByLabelText('Intensity (optional)'), 'vigorous')
    await userEvent.type(within(form).getByLabelText('Notes (optional)'), 'Hill repeats')
    await userEvent.click(within(form).getByRole('button', { name: 'Log exercise' }))
    expect(added).toEqual([{ done_on: today, kind: 'Cycling', minutes: 40, intensity: 'vigorous', notes: 'Hill repeats' }])
    const list = await screen.findByRole('list', { name: 'Exercise sessions' })
    expect(within(list).getByText('Cycling')).toBeInTheDocument()
    expect(within(list).getByText('40 min · vigorous')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Minutes per week' })).getAllByRole('listitem')[0]).toHaveTextContent('40 min')
  })

  it.each([
    [{ kind: '', minutes: '30' }, 'Say what kind of exercise it was.'],
    [{ kind: 'Run', minutes: '0' }, 'Minutes must be a whole number from 1 to 1440.'],
    [{ kind: 'Run', minutes: '' }, 'Minutes must be a whole number from 1 to 1440.'],
  ])('rejects %j', async (input, message) => {
    const { added } = await renderPage()
    const form = screen.getByRole('form', { name: 'Log exercise' })
    if (input.kind) await userEvent.type(within(form).getByLabelText('Type'), input.kind)
    if (input.minutes) await userEvent.type(within(form).getByLabelText('Minutes'), input.minutes)
    await userEvent.click(within(form).getByRole('button', { name: 'Log exercise' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('deletes a session after confirming', async () => {
    await renderPage(fakes([entry('2026-12-14', 25, 'Yoga')]))
    await userEvent.click(screen.getByRole('button', { name: 'Delete Yoga on 2026-12-14' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(await screen.findByText('No exercise logged in the last 8 weeks.')).toBeInTheDocument()
  })
})
