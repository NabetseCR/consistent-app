/** TanStack Query keys for Trips. Logging an expense refreshes ['trips'] (trip totals). */
export const tripKeys = {
  all: ['trips'],
  list: ['trips', 'list'],
  trip: (tripId: string) => ['trips', 'trip', tripId],
  packing: (tripId: string) => ['trips', 'trip', tripId, 'packing'],
  bookings: (tripId: string) => ['trips', 'trip', tripId, 'bookings'],
} as const
