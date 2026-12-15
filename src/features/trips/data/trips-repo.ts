import type { SupabaseClient } from '@supabase/supabase-js'
import { check, personalBook } from '@/features/finances/data/db'
import type { TripStatus } from '../domain/trip-dates'

/** One row of the trip_overview view. Money is in the book's home currency, as exact strings. */
export type Trip = {
  trip_id: string
  name: string
  destinations: string[]
  starts_on: string
  ends_on: string
  confirmed_at: string | null
  local_currency: string | null
  notes: string | null
  status: TripStatus
  days_until: number | null
  planned_total: string
  actual_total: string
  currency: string
}
export type NewTrip = {
  name: string
  destinations: string[]
  starts_on: string
  ends_on: string
  local_currency: string | null
}
export type ItineraryItem = {
  id: string
  day: string
  /** HH:MM, or null for "any time that day". */
  starts_at: string | null
  title: string
  location: string | null
  notes: string | null
}
export type NewItineraryItem = Omit<ItineraryItem, 'id'>

/** Port for the Trips screens; createTripsRepo is the Supabase adapter. */
export type TripsRepo = {
  list(): Promise<{ bookId: string; trips: Trip[] }>
  /** Returns the new trip's id. */
  add(bookId: string, trip: NewTrip): Promise<string>
  get(tripId: string): Promise<{ bookId: string; trip: Trip; itinerary: ItineraryItem[] }>
  setConfirmed(tripId: string, confirmed: boolean): Promise<void>
  remove(tripId: string): Promise<void>
  addItem(bookId: string, tripId: string, item: NewItineraryItem): Promise<void>
  removeItem(itemId: string): Promise<void>
}

const tripColumns =
  'trip_id, name, destinations, starts_on, ends_on, confirmed_at, local_currency, notes, status, days_until, planned_total::text, actual_total::text, currency'

export function createTripsRepo(db: SupabaseClient): TripsRepo {
  return {
    async list() {
      const book = await personalBook(db)
      const trips = check<Trip[]>(await db.from('trip_overview').select(tripColumns).eq('book_id', book.id))
      return { bookId: book.id, trips }
    },
    async add(bookId, trip) {
      return check<{ id: string }>(await db.from('trips').insert({ book_id: bookId, ...trip }).select('id').single()).id
    },
    async get(tripId) {
      const book = await personalBook(db)
      const trip = check<Trip>(await db.from('trip_overview').select(tripColumns).eq('trip_id', tripId).single())
      const rows = check<ItineraryItem[]>(
        await db
          .from('trip_itinerary_items')
          .select('id, day, starts_at, title, location, notes')
          .eq('trip_id', tripId)
          .order('day')
          .order('starts_at', { nullsFirst: false })
          .order('created_at'),
      )
      // Postgres sends time as HH:MM:SS.
      const itinerary = rows.map((i) => ({ ...i, starts_at: i.starts_at?.slice(0, 5) ?? null }))
      return { bookId: book.id, trip, itinerary }
    },
    async setConfirmed(tripId, confirmed) {
      check(await db.from('trips').update({ confirmed_at: confirmed ? new Date().toISOString() : null }).eq('id', tripId))
    },
    async remove(tripId) {
      check(await db.from('trips').delete().eq('id', tripId))
    },
    async addItem(bookId, tripId, item) {
      check(await db.from('trip_itinerary_items').insert({ book_id: bookId, trip_id: tripId, ...item }))
    },
    async removeItem(itemId) {
      check(await db.from('trip_itinerary_items').delete().eq('id', itemId))
    },
  }
}
