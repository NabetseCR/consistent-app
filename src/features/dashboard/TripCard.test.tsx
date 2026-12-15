import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Trip, TripsRepo } from '@/features/trips/data/trips-repo'
import { TripCard } from './TripCard'

const trip = (over: Partial<Trip>): Trip => ({
  trip_id: 't-japan', name: 'Japan', destinations: ['Tokyo', 'Kyoto'], starts_on: '2027-01-14', ends_on: '2027-01-16',
  confirmed_at: '2026-12-01T00:00:00Z', local_currency: 'JPY', notes: null, status: 'upcoming', days_until: 30,
  planned_total: '0', actual_total: '0', currency: 'USD', ...over,
})
const repo = (trips: Trip[]) => ({ list: async () => ({ bookId: 'book-1', trips: structuredClone(trips) }) }) as unknown as TripsRepo

async function renderCard(trips: Trip[]) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TripCard trips={repo(trips)} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const region = await screen.findByRole('region', { name: 'Next trip' })
  await within(region).findByRole('link')
  return region
}

describe('TripCard', () => {
  it('shows the soonest confirmed trip with its countdown, linking to it', async () => {
    const region = await renderCard([
      trip({ trip_id: 't-peru', name: 'Peru', starts_on: '2027-06-01', ends_on: '2027-06-10', days_until: 168 }),
      trip({ trip_id: 't-idea', name: 'Iceland', confirmed_at: null, status: 'planning', days_until: null }),
      trip({}),
    ])
    expect(within(region).getByRole('link', { name: 'Japan' })).toHaveAttribute('href', '/trips/t-japan')
    expect(region).toHaveTextContent('In 30 days')
    expect(region).toHaveTextContent('Tokyo · Kyoto')
    expect(region).toHaveTextContent('Jan 14 – 16, 2027')
    expect(region).not.toHaveTextContent('Peru')
  })

  it('shows a trip in progress first', async () => {
    const region = await renderCard([trip({}), trip({ trip_id: 't-now', name: 'Lisbon', starts_on: '2026-12-14', ends_on: '2026-12-18', status: 'in_progress', days_until: null })])
    expect(within(region).getByRole('link', { name: 'Lisbon' })).toBeInTheDocument()
    expect(region).toHaveTextContent('Happening now')
  })

  it('invites planning when no trip is confirmed', async () => {
    const region = await renderCard([trip({ status: 'planning', confirmed_at: null, days_until: null }), trip({ trip_id: 't-old', status: 'past', days_until: null })])
    expect(region).toHaveTextContent('No upcoming trips.')
    expect(within(region).getByRole('link', { name: 'Plan one' })).toHaveAttribute('href', '/trips')
  })
})
