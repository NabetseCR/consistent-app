/** A trip an income or expense can belong to. Finances only needs its id and name. */
export type TripOption = { id: string; name: string }

/**
 * Port for the trip picker. The Trips feature provides the adapter in routes,
 * so Finances never imports from Trips.
 */
export type TripOptionsRepo = { load(): Promise<TripOption[]> }
