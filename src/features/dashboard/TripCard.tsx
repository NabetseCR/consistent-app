import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { tripKeys } from '@/features/trips/data/query-keys'
import type { TripsRepo } from '@/features/trips/data/trips-repo'
import { countdownText, dateRange, sortTrips } from '@/features/trips/domain/trip-dates'

/** Container: the trip happening now, or else the soonest confirmed one, with its countdown. */
export function TripCard({ trips }: { trips: TripsRepo }) {
  const list = useQuery({ queryKey: tripKeys.list, queryFn: () => trips.list() })
  const next = list.data && sortTrips(list.data.trips).find((t) => t.status === 'in_progress' || t.status === 'upcoming')

  return (
    <Card role="region" aria-labelledby="next-trip-heading">
      <CardHeader>
        <h2 id="next-trip-heading" className="text-lg font-semibold">Next trip</h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-0.5 text-sm">
        {list.isError && <p role="alert">Could not load your trips.</p>}
        {list.data &&
          (next ? (
            <>
              <span className="flex flex-wrap items-baseline gap-x-2">
                <Link to={`/trips/${next.trip_id}`} className="font-medium underline underline-offset-2">{next.name}</Link>
                <span className="font-medium">{next.status === 'in_progress' ? 'Happening now' : countdownText(next.days_until)}</span>
              </span>
              <span className="text-muted-foreground">{next.destinations.join(' · ')}</span>
              <span className="text-muted-foreground">{dateRange(next.starts_on, next.ends_on)}</span>
            </>
          ) : (
            <p className="text-muted-foreground">
              No upcoming trips. <Link to="/trips" className="text-foreground font-medium underline underline-offset-2">Plan one</Link>
            </p>
          ))}
      </CardContent>
    </Card>
  )
}
