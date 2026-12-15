import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

export const bookingKinds = ['flight', 'lodging', 'car', 'other'] as const
export type BookingKind = (typeof bookingKinds)[number]

/** A booking reference, text only (SPEC: no file uploads). Times are ISO instants. */
export type Booking = {
  id: string
  kind: BookingKind
  provider: string
  confirmation_code: string | null
  starts_at: string | null
  ends_at: string | null
  url: string | null
  notes: string | null
}
export type NewBooking = Omit<Booking, 'id'>

/** Port for a trip's bookings. */
export type BookingsRepo = {
  load(tripId: string): Promise<Booking[]>
  add(bookId: string, tripId: string, booking: NewBooking): Promise<void>
  remove(bookingId: string): Promise<void>
}

export function createBookingsRepo(db: SupabaseClient): BookingsRepo {
  return {
    async load(tripId) {
      return check<Booking[]>(
        await db
          .from('trip_bookings')
          .select('id, kind, provider, confirmation_code, starts_at, ends_at, url, notes')
          .eq('trip_id', tripId)
          .order('starts_at', { nullsFirst: false })
          .order('created_at'),
      )
    },
    async add(bookId, tripId, booking) {
      check(await db.from('trip_bookings').insert({ book_id: bookId, trip_id: tripId, ...booking }))
    },
    async remove(bookingId) {
      check(await db.from('trip_bookings').delete().eq('id', bookingId))
    },
  }
}
