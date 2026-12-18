/** How a recurring item repeats. The dates themselves are computed in SQL (recurrence_dates). */
export type Freq = 'days' | 'weeks' | 'months' | 'years' | 'semimonthly'
export type Rule = { freq: Freq; every: number; starts_on: string; ends_on: string | null }

// Plain dates are read as UTC midnight and formatted in UTC, so the weekday
// and day never shift with the device time zone.
const utc = (date: string) => new Date(`${date}T00:00:00Z`)
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

function repeats({ freq, every, starts_on }: Rule): string {
  const start = utc(starts_on)
  const day = start.getUTCDate()
  const lead = (one: string, many: string) => (every === 1 ? one : `Every ${every} ${many}`)
  switch (freq) {
    case 'semimonthly':
      return '15th and last day of each month'
    case 'days':
      return lead('Daily', 'days')
    case 'weeks':
      return `${lead('Weekly', 'weeks')} on ${weekday.format(start)}s`
    case 'months':
      // Days past the 28th fall on the last day of shorter months.
      return `${lead('Monthly', 'months')} on the ${ordinal(day)}${day > 28 ? ' (or the last day)' : ''}`
    case 'years': {
      const leapDay = start.getUTCMonth() === 1 && day === 29
      return `${lead('Yearly', 'years')} on ${monthDay.format(start)}${leapDay ? ' (or Feb 28)' : ''}`
    }
  }
}

/** "Monthly on the 15th", "Every 2 weeks on Fridays", "15th and last day of each month, until Mar 10, 2027". */
export function describeRule(rule: Rule): string {
  const text = repeats(rule)
  return rule.ends_on ? `${text}, until ${fullDate.format(utc(rule.ends_on))}` : text
}
