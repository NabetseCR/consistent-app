import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Appointment } from '../data/appointments-repo'
import type { CleaningLog, DentalRepo, DentalStatus } from '../data/dental-repo'
import { DentalPage } from './DentalPage'

const today = '2026-12-14'
const visit = (over: Partial<Appointment>): Appointment => ({
  id: crypto.randomUUID(), starts_at: '2026-06-10T15:00:00Z', provider: 'Dra. Solís', category: 'dental', reason: null,
  notes: null, is_cleaning: true, remind_before: [], ...over,
})

function fakes(status: DentalStatus, history: Appointment[] = []) {
  const logged: CleaningLog[] = []
  const intervals: number[] = []
  const repo: DentalRepo = {
    load: async () => ({ timezone: 'America/Costa_Rica', status: { ...status }, history: history.map((h) => ({ ...h })) }),
    setInterval: async (months) => {
      intervals.push(months)
      status.interval_months = months
    },
    logCleaning: async (c) => {
      logged.push(c)
      history.unshift(visit({ starts_at: `${c.on}T15:00:00Z`, provider: c.provider, notes: c.notes }))
      status.last_cleaning_on = c.on
    },
  }
  return { repo, logged, intervals }
}

async function renderPage(f: ReturnType<typeof fakes>) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DentalPage repo={f.repo} today={today} />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'Log a cleaning' })
  return f
}

const status = (over: Partial<DentalStatus> = {}): DentalStatus =>
  ({ interval_months: 6, last_cleaning_on: '2026-06-10', next_cleaning_due: '2026-12-10', ...over })

describe('DentalPage', () => {
  it('SPEC #14: shows the last cleaning and when the next one is due', async () => {
    await renderPage(fakes(status({ next_cleaning_due: '2027-01-10' })))
    expect(screen.getByText('Last cleaning').nextElementSibling).toHaveTextContent('Jun 10, 2026')
    expect(screen.getByText('Next cleaning due').nextElementSibling).toHaveTextContent(/^Jan 10, 2027$/)
  })

  it('says when the next cleaning is overdue', async () => {
    await renderPage(fakes(status()))
    expect(screen.getByText('Next cleaning due').nextElementSibling).toHaveTextContent('Dec 10, 2026 · overdue')
  })

  it('says when no cleaning is logged yet', async () => {
    await renderPage(fakes(status({ last_cleaning_on: null, next_cleaning_due: null })))
    expect(screen.getByText('No cleaning logged yet.')).toBeInTheDocument()
  })

  it('changes the cleaning interval', async () => {
    const { intervals } = await renderPage(fakes(status()))
    await userEvent.selectOptions(screen.getByLabelText('Clean every'), '3')
    expect(intervals).toEqual([3])
  })

  it('logs a cleaning with treatment notes', async () => {
    const { logged } = await renderPage(fakes(status({ last_cleaning_on: null, next_cleaning_due: null })))
    const form = screen.getByRole('form', { name: 'Log a cleaning' })
    await userEvent.type(within(form).getByLabelText('Dentist'), 'Dra. Solís')
    await userEvent.type(within(form).getByLabelText('Treatment notes (optional)'), 'No cavities')
    await userEvent.click(within(form).getByRole('button', { name: 'Log cleaning' }))
    expect(logged).toEqual([{ on: today, provider: 'Dra. Solís', notes: 'No cavities' }])
    expect(await screen.findByText('No cavities')).toBeInTheDocument()
  })

  it('needs the dentist', async () => {
    const { logged } = await renderPage(fakes(status()))
    const form = screen.getByRole('form', { name: 'Log a cleaning' })
    await userEvent.click(within(form).getByRole('button', { name: 'Log cleaning' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Say who did the cleaning.')
    expect(logged).toHaveLength(0)
  })

  it('lists dental visits, cleanings marked, newest first', async () => {
    await renderPage(fakes(status(), [
      visit({ starts_at: '2026-08-01T15:00:00Z', is_cleaning: false, reason: 'Filling', notes: 'Upper left molar' }),
      visit({}),
    ]))
    const items = within(screen.getByRole('list', { name: 'Dental history' })).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Aug 1, 2026')
    expect(items[0]).toHaveTextContent('Filling')
    expect(items[0]).toHaveTextContent('Upper left molar')
    expect(items[1]).toHaveTextContent('Cleaning')
  })
})
