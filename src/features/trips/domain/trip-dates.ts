import { addDays } from '@/lib/month'

export type TripStatus = 'planning' | 'upcoming' | 'in_progress' | 'past'

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
// ICU puts thin spaces around the range dash; plain spaces read the same and test cleanly.
const plain = (text: string) => text.replace(/\u2009/g, ' ')
const rangeFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const dayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Every date of the trip, first to last (UTC math: no time zone can shift a day). */
export function tripDays(startsOn: string, endsOn: string): string[] {
  const days: string[] = []
  for (let day = startsOn; day <= endsOn; day = addDays(day, 1)) days.push(day)
  return days
}

export const dateRange = (startsOn: string, endsOn: string) =>
  plain(rangeFormat.formatRange(utc(startsOn), utc(endsOn)))

/** "Thu, Jan 14" */
export const dayLabel = (iso: string) => dayFormat.format(utc(iso))

export function statusLabel(status: TripStatus): string {
  switch (status) {
    case 'planning':
      return 'Planning'
    case 'upcoming':
      return 'Upcoming'
    case 'in_progress':
      return 'In progress'
    case 'past':
      return 'Past'
  }
}

export function countdownText(daysUntil: number | null): string | null {
  if (daysUntil === null) return null
  return daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil} days`
}

const statusRank: Record<TripStatus, number> = { in_progress: 0, upcoming: 1, planning: 2, past: 3 }

/** Happening now, then soonest upcoming, then ideas, then the most recent past trips. */
export function sortTrips<T extends { status: TripStatus; starts_on: string }>(trips: T[]): T[] {
  return [...trips].sort((a, b) => {
    const rank = statusRank[a.status] - statusRank[b.status]
    if (rank !== 0) return rank
    return a.status === 'past' ? b.starts_on.localeCompare(a.starts_on) : a.starts_on.localeCompare(b.starts_on)
  })
}
