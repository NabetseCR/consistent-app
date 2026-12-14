/** Pure helpers for the ledger. Dates are ISO strings (YYYY-MM-DD). Month helpers live in @/lib/month. */

type Rate = { currency: string; rate_to_base: string; valid_from: string }

/**
 * The rate that prefills a transaction: exactly 1 in the base currency, else the
 * latest manual rate whose valid_from is on or before the transaction date.
 */
export function rateFor(rates: readonly Rate[], currency: string, date: string, base: string) {
  if (currency === base) return { rate_to_base: '1', valid_from: null }
  const best = rates
    .filter((r) => r.currency === currency && r.valid_from <= date) // ISO dates compare as strings
    .reduce<Rate | null>((a, r) => (!a || r.valid_from > a.valid_from ? r : a), null)
  return best && { rate_to_base: best.rate_to_base, valid_from: best.valid_from }
}
