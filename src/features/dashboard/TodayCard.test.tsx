import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Appointment, AppointmentsRepo } from '@/features/health/data/appointments-repo'
import type { HabitToday, HabitsRepo } from '@/features/health/data/habits-repo'
import type { Dose, MedicationsRepo } from '@/features/health/data/medications-repo'
import { TodayCard } from './TodayCard'

const NOW = new Date('2026-12-15T12:00:00Z')

const dose = (over: Partial<Dose>): Dose => ({
  id: 'd-1', medication_id: 'm-1', name: 'Vitamin D', dose: '1 tablet', due_at: '2026-12-15T08:00:00Z', status: 'pending', ...over,
})
const appointment = (over: Partial<Appointment>): Appointment => ({
  id: 'a-1', starts_at: '2026-12-17T15:30:00Z', provider: 'Dr. Mora', category: 'doctor', reason: null, notes: null,
  is_cleaning: false, remind_before: [], ...over,
} as Appointment)
const habit = (over: Partial<HabitToday>): HabitToday => ({
  habit_id: 'h-1', name: 'Stretch', kind: 'check', goal: 1, today: '2026-12-15', count: 0, complete: false,
  days_tracked: 1, days_complete: 0, rate: '0', ...over,
})

function fakes(seed: { doses?: Dose[]; appointments?: Appointment[]; habits?: HabitToday[] } = {}) {
  const doses = seed.doses ?? []
  const habits = seed.habits ?? []
  const counts: [string, string, number][] = []
  const medications = {
    load: async () => ({ timezone: 'UTC', doses: structuredClone(doses), medications: [] }),
    mark: async (id: string, status: Dose['status']) => {
      doses.find((d) => d.id === id)!.status = status
    },
  } as unknown as MedicationsRepo
  const appointments = {
    upcoming: async () => ({ timezone: 'UTC', appointments: structuredClone(seed.appointments ?? []) }),
  } as unknown as AppointmentsRepo
  const habitsRepo = {
    loadToday: async () => structuredClone(habits),
    setCount: async (id: string, day: string, count: number) => {
      counts.push([id, day, count])
      const h = habits.find((x) => x.habit_id === id)!
      h.count = count
      h.complete = count >= h.goal
    },
  } as unknown as HabitsRepo
  return { repos: { medications, appointments, habits: habitsRepo }, doses, counts }
}

async function renderCard(f: ReturnType<typeof fakes>) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TodayCard {...f.repos} now={NOW} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const region = await screen.findByRole('region', { name: 'Today' })
  await within(region).findByRole('heading', { name: 'Habits' })
  return region
}

describe('TodayCard', () => {
  it('marks a pending dose taken, and counts what is done', async () => {
    const f = fakes({ doses: [dose({}), dose({ id: 'd-2', name: 'Iron', due_at: '2026-12-15T20:00:00Z' })] })
    const region = await renderCard(f)
    expect(await within(region).findByText('0 of 2 doses done')).toBeInTheDocument()
    const list = within(region).getByRole('list', { name: 'Doses due today' })
    const vitamin = within(list).getByRole('listitem', { name: 'Vitamin D at 08:00' })
    await userEvent.click(within(vitamin).getByRole('button', { name: 'Taken' }))
    expect(await within(region).findByText('1 of 2 doses done')).toBeInTheDocument()
    expect(f.doses[0]?.status).toBe('taken')
    expect(within(region).queryByRole('listitem', { name: 'Vitamin D at 08:00' })).not.toBeInTheDocument()
    expect(within(region).getByRole('listitem', { name: 'Iron at 20:00' })).toBeInTheDocument()
  })

  it('says when every dose is done', async () => {
    const region = await renderCard(fakes({ doses: [dose({ status: 'skipped' })] }))
    expect(await within(region).findByText('All doses done for today.')).toBeInTheDocument()
    expect(within(region).getByText('1 of 1 dose done')).toBeInTheDocument()
  })

  it('shows no-dose text when nothing is due', async () => {
    const region = await renderCard(fakes())
    expect(await within(region).findByText('No doses due today.')).toBeInTheDocument()
  })

  it('lists appointments in the next 7 days only', async () => {
    const region = await renderCard(
      fakes({ appointments: [appointment({}), appointment({ id: 'a-2', provider: 'Dentist Vargas', starts_at: '2026-12-23T10:00:00Z' })] }),
    )
    const list = await within(region).findByRole('list', { name: 'Appointments this week' })
    expect(list).toHaveTextContent('Thu, Dec 17 · 15:30 · Dr. Mora')
    expect(region).not.toHaveTextContent('Dentist Vargas')
  })

  it('says when no appointment is coming up this week', async () => {
    const region = await renderCard(fakes({ appointments: [appointment({ starts_at: '2027-01-30T10:00:00Z' })] }))
    expect(await within(region).findByText('No appointments in the next 7 days.')).toBeInTheDocument()
  })

  it('checks off a pending habit, which then leaves the list', async () => {
    const f = fakes({ habits: [habit({}), habit({ habit_id: 'h-2', name: 'Water', kind: 'count', goal: 8, count: 3 }), habit({ habit_id: 'h-3', name: 'Read', count: 1, complete: true })] })
    const region = await renderCard(f)
    const list = await within(region).findByRole('list', { name: 'Habits pending today' })
    expect(within(list).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Stretch', 'Water'])
    expect(within(list).queryByRole('button', { name: /Archive/ })).not.toBeInTheDocument()

    await userEvent.click(within(list).getByRole('button', { name: 'Add one to Water' }))
    expect(f.counts).toEqual([['h-2', '2026-12-15', 4]])
    await userEvent.click(within(list).getByRole('checkbox', { name: 'Stretch done today' }))
    expect(f.counts.at(-1)).toEqual(['h-1', '2026-12-15', 1])
    expect(await within(region).findByText('4 / 8')).toBeInTheDocument()
    await expect.poll(() => within(list).queryByRole('listitem', { name: 'Stretch' })).toBeNull()
  })

  it('says when every habit is done today', async () => {
    const region = await renderCard(fakes({ habits: [habit({ count: 1, complete: true })] }))
    expect(await within(region).findByText('All habits done for today.')).toBeInTheDocument()
  })
})
