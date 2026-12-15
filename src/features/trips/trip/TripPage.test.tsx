import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ItineraryItem, NewItineraryItem, Trip, TripBudgetRow, TripsRepo } from '../data/trips-repo'
import type { BookingsRepo } from '../data/bookings-repo'
import type { PackingRepo } from '../data/packing-repo'
import { TripPage } from './TripPage'

const noPacking = { load: async () => ({ items: [], templates: [] }) } as unknown as PackingRepo
const noBookings = { load: async () => [] } as unknown as BookingsRepo

const japan: Trip = {
  trip_id: 't-japan', name: 'Japan', destinations: ['Tokyo', 'Kyoto'], starts_on: '2027-01-14', ends_on: '2027-01-16',
  confirmed_at: null, local_currency: 'JPY', notes: null, status: 'planning', days_until: null,
  planned_total: '0', actual_total: '0', currency: 'CRC',
}

function fakes(items: ItineraryItem[] = []) {
  let trip = { ...japan }
  const added: NewItineraryItem[] = []
  const removed: string[] = []
  let deleted = false
  const budget: TripBudgetRow[] = []
  const planned: [string, string][] = []
  const repo = {
    get: async () => ({
      bookId: 'book-1',
      trip: { ...trip },
      itinerary: items.map((i) => ({ ...i })),
      budget: budget.map((r) => ({ ...r })),
      categories: [{ id: 'c-food', name: 'Food' }, { id: 'c-lodging', name: 'Lodging' }],
    }),
    setPlanned: async (_book: string, _trip: string, categoryId: string, amount: string) => {
      planned.push([categoryId, amount])
      const total = (Number(trip.planned_total) + Number(amount)).toFixed(2)
      trip = { ...trip, planned_total: total }
      budget.push({ category_id: categoryId, category_name: 'Lodging', planned: amount, actual: '0' })
    },
    setConfirmed: async (_id: string, confirmed: boolean) => {
      trip = confirmed
        ? { ...trip, confirmed_at: '2026-12-15T00:00:00Z', status: 'upcoming', days_until: 30 }
        : { ...trip, confirmed_at: null, status: 'planning', days_until: null }
    },
    remove: async () => {
      deleted = true
    },
    addItem: async (_book: string, _trip: string, item: NewItineraryItem) => {
      added.push(item)
      items.push({ id: `i-${added.length}`, ...item })
    },
    removeItem: async (id: string) => {
      removed.push(id)
      items.splice(items.findIndex((i) => i.id === id), 1)
    },
  } as unknown as TripsRepo
  return { repo, added, removed, planned, isDeleted: () => deleted }
}

async function renderPage(f: ReturnType<typeof fakes>) {
  render(
    <MemoryRouter initialEntries={['/trips/t-japan']}>
      <QueryClientProvider client={new QueryClient()}>
        <Routes>
          <Route path="/trips" element={<p>trips list</p>} />
          <Route path="/trips/:tripId" element={<TripPage repo={f.repo} packing={noPacking} bookings={noBookings} tripId="t-japan" />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 2, name: 'Japan' })
  return f
}

const item = (over: Partial<ItineraryItem>): ItineraryItem => ({
  id: 'i-x', day: '2027-01-14', starts_at: null, title: 'Walk', location: null, notes: null, ...over,
})

describe('TripPage', () => {
  it('plans the trip budget in the home currency', async () => {
    const f = await renderPage(fakes())
    const region = screen.getByRole('region', { name: 'Budget' })
    expect(region).toHaveTextContent('In CRC. Expenses you log in Finances for this trip count here, each converted with its own rate.')
    const form = within(region).getByRole('form', { name: 'Add to budget' })
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Lodging')
    await userEvent.type(within(form).getByLabelText('Planned amount'), '400000')
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))

    expect(f.planned).toEqual([['c-lodging', '400000.00']])
    expect(await within(region).findByLabelText('Planned for Lodging')).toBeInTheDocument()
    expect(within(region).getByText(/spent of CRC\s400,000\.00 planned/)).toBeInTheDocument()
  })

  it('shows the trip and confirms it, moving it from planning to upcoming', async () => {
    await renderPage(fakes())
    expect(screen.getByText('Tokyo · Kyoto')).toBeInTheDocument()
    expect(screen.getByText('Jan 14 – 16, 2027')).toBeInTheDocument()
    expect(screen.getByText('Planning')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Mark as confirmed' }))
    expect(await screen.findByText('Upcoming')).toBeInTheDocument()
    expect(screen.getByText('In 30 days')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Back to planning' }))
    expect(await screen.findByText('Planning')).toBeInTheDocument()
  })

  it('groups the itinerary by day, ordered by time, untimed items last', async () => {
    await renderPage(
      fakes([
        item({ id: 'a', day: '2027-01-15', title: 'Free afternoon' }),
        item({ id: 'b', day: '2027-01-14', starts_at: '15:00', title: 'Check in', location: 'Shinjuku' }),
        item({ id: 'c', day: '2027-01-14', starts_at: '09:00', title: 'Land at Narita' }),
      ]),
    )
    const day1 = screen.getByRole('list', { name: 'Day 1, Thu, Jan 14' })
    expect(within(day1).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('09:00Land at Narita'),
      expect.stringContaining('15:00Check inShinjuku'),
    ])
    expect(within(screen.getByRole('list', { name: 'Day 2, Fri, Jan 15' })).getByText('Free afternoon')).toBeInTheDocument()
    expect(screen.getByText('Nothing planned for Day 3, Sat, Jan 16.')).toBeInTheDocument()
  })

  it('adds an itinerary item to a chosen day', async () => {
    const f = await renderPage(fakes())
    const form = screen.getByRole('form', { name: 'New itinerary item' })
    await userEvent.selectOptions(within(form).getByLabelText('Day'), '2027-01-15')
    await userEvent.type(within(form).getByLabelText('Time (optional)'), '10:30')
    await userEvent.type(within(form).getByLabelText('What'), 'Fushimi Inari')
    await userEvent.type(within(form).getByLabelText('Where (optional)'), 'Kyoto')
    await userEvent.click(within(form).getByRole('button', { name: 'Add to itinerary' }))

    expect(await within(screen.getByRole('list', { name: 'Day 2, Fri, Jan 15' })).findByText('Fushimi Inari')).toBeInTheDocument()
    expect(f.added).toEqual([{ day: '2027-01-15', starts_at: '10:30', title: 'Fushimi Inari', location: 'Kyoto', notes: null }])
  })

  it('needs a title for an itinerary item', async () => {
    const f = await renderPage(fakes())
    const form = screen.getByRole('form', { name: 'New itinerary item' })
    await userEvent.click(within(form).getByRole('button', { name: 'Add to itinerary' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Say what is planned.')
    expect(f.added).toEqual([])
  })

  it('removes an itinerary item after confirming', async () => {
    const f = await renderPage(fakes([item({ id: 'b', title: 'Check in' })]))
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true)
    await userEvent.click(screen.getByRole('button', { name: 'Remove Check in' }))
    expect(await screen.findByText('Nothing planned for Day 1, Thu, Jan 14.')).toBeInTheDocument()
    expect(f.removed).toEqual(['b'])
  })

  it('deletes the trip after confirming and returns to the list', async () => {
    const f = await renderPage(fakes())
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true)
    await userEvent.click(screen.getByRole('button', { name: 'Delete trip' }))
    expect(await screen.findByText('trips list')).toBeInTheDocument()
    expect(f.isDeleted()).toBe(true)
  })
})
