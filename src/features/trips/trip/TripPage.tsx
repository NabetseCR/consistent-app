import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { tripKeys } from '../data/query-keys'
import type { BookingsRepo } from '../data/bookings-repo'
import type { PackingRepo } from '../data/packing-repo'
import type { TripsRepo } from '../data/trips-repo'
import { countdownText, dateRange } from '../domain/trip-dates'
import { StatusBadge } from '../StatusBadge'
import { BookingsSection } from './BookingsSection'
import { BudgetSection } from './BudgetSection'
import { ItinerarySection } from './ItinerarySection'
import { PackingSection } from './PackingSection'

/** Container for one trip: header, confirm/delete, and its sections. */
type Props = { repo: TripsRepo; packing: PackingRepo; bookings: BookingsRepo; tripId: string }

export function TripPage({ repo, packing, bookings, tripId }: Props) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const query = useQuery({ queryKey: tripKeys.trip(tripId), queryFn: () => repo.get(tripId) })
  const refresh = () => queryClient.invalidateQueries({ queryKey: tripKeys.all })

  if (query.isError) return <p role="alert">Could not load this trip.</p>
  if (!query.data) return <p aria-busy="true">Loading trip…</p>

  const { bookId, trip, itinerary, budget, categories } = query.data
  const countdown = countdownText(trip.days_until)
  const act = async (action: () => Promise<unknown>) => {
    try {
      setError(null)
      await action()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-semibold">{trip.name}</h2>
          <StatusBadge status={trip.status} />
          {countdown && <span className="text-muted-foreground text-sm">{countdown}</span>}
        </div>
        <span className="text-muted-foreground text-sm">{trip.destinations.join(' · ')}</span>
        <span className="text-muted-foreground text-sm">{dateRange(trip.starts_on, trip.ends_on)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {trip.confirmed_at === null ? (
          <Button size="sm" onClick={() => void act(async () => { await repo.setConfirmed(tripId, true); await refresh() })}>
            Mark as confirmed
          </Button>
        ) : (
          trip.status !== 'past' && (
            <Button size="sm" variant="outline" onClick={() => void act(async () => { await repo.setConfirmed(tripId, false); await refresh() })}>
              Back to planning
            </Button>
          )
        )}
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive ml-auto"
          onClick={() => {
            if (!window.confirm(`Delete “${trip.name}” with its itinerary? Expenses linked to it stay in Finances.`)) return
            void act(async () => {
              await repo.remove(tripId)
              await refresh()
              await navigate('/trips')
            })
          }}
        >
          Delete trip
        </Button>
      </div>
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <BudgetSection
        currency={trip.currency}
        rows={budget}
        categories={categories}
        totals={{ planned: trip.planned_total, actual: trip.actual_total }}
        onSet={async (categoryId, amount) => {
          await repo.setPlanned(bookId, tripId, categoryId, amount)
          await refresh()
        }}
      />
      <ItinerarySection
        trip={trip}
        items={itinerary}
        onAdd={async (item) => {
          await repo.addItem(bookId, tripId, item)
          await refresh()
        }}
        onRemove={async (id) => {
          await repo.removeItem(id)
          await refresh()
        }}
      />
      <BookingsSection repo={bookings} bookId={bookId} tripId={tripId} />
      <PackingSection repo={packing} bookId={bookId} tripId={tripId} />
    </div>
  )
}
