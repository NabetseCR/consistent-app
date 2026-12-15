import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { NewTrip, Trip, TripsRepo } from '../data/trips-repo'
import type { RatesRepo } from '@/features/finances/data/rates-repo'
import { TripsPage } from './TripsPage'

export const trip = (over: Partial<Trip>): Trip => ({
  trip_id: 't-japan', name: 'Japan', destinations: ['Tokyo', 'Kyoto'], starts_on: '2027-01-14', ends_on: '2027-01-23',
  confirmed_at: '2026-12-01T00:00:00Z', local_currency: 'JPY', notes: null, status: 'upcoming', days_until: 30,
  planned_total: '0', actual_total: '0', currency: 'CRC', ...over,
})

const rates: RatesRepo = {
  load: async () => ({
    bookId: 'book-1',
    baseCurrency: 'CRC',
    rates: [{ id: 'r1', currency: 'JPY', rate_to_base: '3.5', valid_from: '2026-12-01' }],
  }),
  add: async () => {},
}

function fakes(trips: Trip[]) {
  const added: NewTrip[] = []
  const repo = {
    list: async () => ({ bookId: 'book-1', trips: trips.map((t) => ({ ...t })) }),
    add: async (_book: string, t: NewTrip) => {
      added.push(t)
      return 't-new'
    },
  } as unknown as TripsRepo
  return { repo, added }
}

async function renderPage(f: ReturnType<typeof fakes>) {
  render(
    <MemoryRouter initialEntries={['/trips']}>
      <QueryClientProvider client={new QueryClient()}>
        <Routes>
          <Route path="/trips" element={<TripsPage repo={f.repo} rates={rates} />} />
          <Route path="/trips/:tripId" element={<p>trip page</p>} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('form', { name: 'New trip' })
  return f
}

describe('TripsPage', () => {
  it('offers home, the usual currencies and any rated one as the local currency', async () => {
    await renderPage(fakes([]))
    const select = within(screen.getByRole('form', { name: 'New trip' })).getByLabelText('Local currency')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Same as home (CRC)', 'USD', 'PHP', 'JPY'])
  })

  it('lists trips soonest first with status, dates, places and countdown', async () => {
    await renderPage(
      fakes([
        trip({ trip_id: 't-old', name: 'Paris', destinations: ['Paris'], starts_on: '2026-05-01', ends_on: '2026-05-05', status: 'past', days_until: null }),
        trip({ trip_id: 't-idea', name: 'Peru', destinations: ['Lima'], starts_on: '2027-06-01', ends_on: '2027-06-10', confirmed_at: null, status: 'planning', days_until: null }),
        trip({}),
      ]),
    )
    const items = within(screen.getByRole('list', { name: 'Trips' })).getAllByRole('listitem')
    expect(items.map((i) => within(i).getByRole('link').textContent)).toEqual(['Japan', 'Peru', 'Paris'])
    expect(items[0]).toHaveTextContent('Upcoming')
    expect(items[0]).toHaveTextContent('Tokyo · Kyoto')
    expect(items[0]).toHaveTextContent('Jan 14 – 23, 2027')
    expect(items[0]).toHaveTextContent('In 30 days')
    expect(items[1]).toHaveTextContent('Planning')
    expect(items[2]).toHaveTextContent('Past')
  })

  it('shows an empty state', async () => {
    await renderPage(fakes([]))
    expect(screen.getByText('No trips yet. Plan your first one below.')).toBeInTheDocument()
  })

  it('creates a trip and opens it', async () => {
    const f = await renderPage(fakes([]))
    const form = screen.getByRole('form', { name: 'New trip' })
    await userEvent.type(within(form).getByLabelText('Trip name'), 'Japan')
    await userEvent.type(within(form).getByLabelText('Destinations'), 'Tokyo, Kyoto ,')
    await userEvent.type(within(form).getByLabelText('Starts'), '2027-01-14')
    await userEvent.type(within(form).getByLabelText('Ends'), '2027-01-23')
    await userEvent.selectOptions(within(form).getByLabelText('Local currency'), 'PHP')
    await userEvent.click(within(form).getByRole('button', { name: 'Create trip' }))

    expect(await screen.findByText('trip page')).toBeInTheDocument()
    expect(f.added).toEqual([
      { name: 'Japan', destinations: ['Tokyo', 'Kyoto'], starts_on: '2027-01-14', ends_on: '2027-01-23', local_currency: 'PHP' },
    ])
  })

  it('checks the form before saving', async () => {
    const f = await renderPage(fakes([]))
    const form = screen.getByRole('form', { name: 'New trip' })
    await userEvent.click(within(form).getByRole('button', { name: 'Create trip' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter a trip name.')

    await userEvent.type(within(form).getByLabelText('Trip name'), 'Japan')
    await userEvent.click(within(form).getByRole('button', { name: 'Create trip' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Add at least one destination.')

    await userEvent.type(within(form).getByLabelText('Destinations'), 'Tokyo')
    await userEvent.type(within(form).getByLabelText('Starts'), '2027-01-23')
    await userEvent.type(within(form).getByLabelText('Ends'), '2027-01-14')
    await userEvent.click(within(form).getByRole('button', { name: 'Create trip' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('The trip must end on or after its start.')
    expect(f.added).toEqual([])
  })
})
