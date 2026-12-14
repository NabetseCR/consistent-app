/** Month helpers shared by every area. Dates are ISO strings (YYYY-MM-DD), months are YYYY-MM. */

const pad = (n: number) => String(n).padStart(2, '0')

export function shiftMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const index = y * 12 + (m - 1) + by
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

/** Half-open range [from, to) for querying a month's transactions. */
export function monthBounds(month: string) {
  return { from: `${month}-01`, to: `${shiftMonth(month, 1)}-01` }
}

/** "December 2026" in the browser's locale. UTC so the month never shifts with the device's zone. */
export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

/** A month as Sunday-first weeks of ISO dates, padded with null, for calendar views. */
export function monthGrid(month: string): (string | null)[][] {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (string | null)[] = Array.from({ length: first.getUTCDay() }, () => null)
  for (let d = 1; d <= days; d++) cells.push(`${month}-${pad(d)}`)
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}

const utcDate = (iso: string) => {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** 2026-12-27 + 7 → 2027-01-03. UTC math, so no device zone or DST can shift it. */
export function addDays(iso: string, days: number): string {
  const date = utcDate(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** The Sunday that starts the week of a date (weeks start on Sunday across the app). */
export const weekStart = (iso: string) => addDays(iso, -utcDate(iso).getUTCDay())
