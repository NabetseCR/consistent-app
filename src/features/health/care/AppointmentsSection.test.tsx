import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Appointment, AppointmentsRepo, NewAppointment } from '../data/appointments-repo'
import { AppointmentsSection } from './AppointmentsSection'

const appt = (over: Partial<Appointment>): Appointment => ({
  id: crypto.randomUUID(), starts_at: '2026-12-20T15:30:00Z', provider: 'Dr. Mora', category: 'medical', reason: 'Checkup',
  notes: null, is_cleaning: false, remind_before: [1440, 60], ...over,
})

function fakes(seed: Appointment[] = []) {
  let list = seed
  const added: NewAppointment[] = []
  const repo: AppointmentsRepo = {
    upcoming: async () => ({ timezone: 'America/Costa_Rica', appointments: list.map((a) => ({ ...a })) }),
    add: async (a) => {
      added.push(a)
      list = [...list, appt(a)]
    },
    remove: async (id) => {
      list = list.filter((a) => a.id !== id)
    },
  }
  return { repo, added }
}

async function renderSection(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppointmentsSection repo={f.repo} />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'New appointment' })
  return f
}

describe('AppointmentsSection', () => {
  it('lists upcoming appointments soonest first, in local time, with their reminders', async () => {
    await renderSection(fakes([
      appt({ starts_at: '2026-12-28T15:00:00Z', provider: 'Dra. Solís', category: 'dental', reason: null, remind_before: [] }),
      appt({}),
    ]))
    const items = within(screen.getByRole('list', { name: 'Upcoming appointments' })).getAllByRole('listitem')
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual(['Dr. Mora on Sun, Dec 20', 'Dra. Solís on Mon, Dec 28'])
    expect(items[0]).toHaveTextContent('09:30') // 15:30 UTC in Costa Rica
    expect(items[0]).toHaveTextContent('Medical · Checkup')
    expect(items[0]).toHaveTextContent('Reminders 1 day and 1 hour before')
    expect(items[1]).toHaveTextContent('No reminders')
  })

  it('adds an appointment with the default reminders', async () => {
    const { added } = await renderSection()
    const form = screen.getByRole('form', { name: 'New appointment' })
    await userEvent.type(within(form).getByLabelText('Provider'), 'Dr. Mora')
    await userEvent.type(within(form).getByLabelText('Date'), '2026-12-20')
    await userEvent.clear(within(form).getByLabelText('Time'))
    await userEvent.type(within(form).getByLabelText('Time'), '09:30')
    await userEvent.type(within(form).getByLabelText('Reason (optional)'), 'Checkup')
    await userEvent.click(within(form).getByRole('button', { name: 'Add appointment' }))
    expect(added).toEqual([{
      starts_at: new Date('2026-12-20T09:30').toISOString(), // the device's zone, adopted by the profile
      provider: 'Dr. Mora', category: 'medical', reason: 'Checkup', notes: null, is_cleaning: false, remind_before: [1440, 60],
    }])
  })

  it('a dental appointment can be a cleaning, and reminders are chosen', async () => {
    const { added } = await renderSection()
    const form = screen.getByRole('form', { name: 'New appointment' })
    expect(within(form).queryByLabelText('This is a cleaning')).not.toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Provider'), 'Dra. Solís')
    await userEvent.type(within(form).getByLabelText('Date'), '2026-12-28')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'dental')
    await userEvent.click(within(form).getByLabelText('This is a cleaning'))
    await userEvent.click(within(form).getByRole('checkbox', { name: '1 week before' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: '1 hour before' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Add appointment' }))
    expect(added[0]).toMatchObject({ category: 'dental', is_cleaning: true, remind_before: [10080, 1440] })
  })

  it.each([
    ['provider', 'Say who the appointment is with.'],
    ['date', 'Pick a date.'],
  ])('rejects a missing %s', async (missing, message) => {
    const { added } = await renderSection()
    const form = screen.getByRole('form', { name: 'New appointment' })
    if (missing !== 'provider') await userEvent.type(within(form).getByLabelText('Provider'), 'X')
    if (missing !== 'date') await userEvent.type(within(form).getByLabelText('Date'), '2026-12-20')
    await userEvent.click(within(form).getByRole('button', { name: 'Add appointment' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('deletes an appointment after confirming', async () => {
    await renderSection(fakes([appt({})]))
    await userEvent.click(screen.getByRole('button', { name: 'Delete Dr. Mora on Sun, Dec 20' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(await screen.findByText('No upcoming appointments.')).toBeInTheDocument()
  })
})
