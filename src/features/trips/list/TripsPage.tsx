import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { financeKeys } from '@/features/finances/data/query-keys'
import type { RatesRepo } from '@/features/finances/data/rates-repo'
import { currencyChoices } from '@/features/finances/domain/currencies'
import { tripKeys } from '../data/query-keys'
import type { Trip, TripsRepo } from '../data/trips-repo'
import { countdownText, dateRange, sortTrips } from '../domain/trip-dates'
import { StatusBadge } from '../StatusBadge'
import { NewTripForm } from './NewTripForm'

/** Container: the trip list and the new-trip form, which opens the trip it creates. */
export function TripsPage({ repo, rates }: { repo: TripsRepo; rates: RatesRepo }) {
  const navigate = useNavigate()
  const trips = useQuery({ queryKey: tripKeys.list, queryFn: () => repo.list() })
  // Same key as Setup's Exchange rates: a currency with a rate can be a trip's local currency.
  const fx = useQuery({ queryKey: financeKeys.rates, queryFn: () => rates.load() })
  const heading = <h2 className="text-xl font-semibold">Trips</h2>

  if (trips.isError || fx.isError) return <>{heading}<p role="alert">Could not load your trips.</p></>
  if (!trips.data || !fx.data) return <>{heading}<p aria-busy="true">Loading trips…</p></>

  const { bookId } = trips.data
  const sorted = sortTrips(trips.data.trips)
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <Card>
        <CardContent>
          {sorted.length === 0 ? (
            <p className="text-muted-foreground text-sm">No trips yet. Plan your first one below.</p>
          ) : (
            <ul aria-label="Trips" className="flex flex-col divide-y">
              {sorted.map((t) => (
                <TripRow key={t.trip_id} trip={t} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>New trip</CardTitle>
        </CardHeader>
        <CardContent>
          <NewTripForm
            base={fx.data.baseCurrency}
            currencies={currencyChoices(fx.data.baseCurrency, fx.data.rates)}
            onAdd={async (trip) => {
              const id = await repo.add(bookId, trip)
              await navigate(`/trips/${id}`)
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}

function TripRow({ trip }: { trip: Trip }) {
  const countdown = countdownText(trip.days_until)
  return (
    <li className="flex flex-col gap-0.5 py-2">
      <div className="flex items-center gap-2">
        <Link to={`/trips/${trip.trip_id}`} className="font-medium underline-offset-2 hover:underline">
          {trip.name}
        </Link>
        <StatusBadge status={trip.status} />
        {countdown && <span className="text-muted-foreground ml-auto text-xs">{countdown}</span>}
      </div>
      <span className="text-muted-foreground text-sm">{trip.destinations.join(' · ')}</span>
      <span className="text-muted-foreground text-sm">{dateRange(trip.starts_on, trip.ends_on)}</span>
    </li>
  )
}
