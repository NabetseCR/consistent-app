import type { Activity, BmiCategory } from '../data/body-repo'

export const activityLabels: Record<Activity, { short: string; long: string }> = {
  sedentary: { short: 'Little or no exercise', long: 'Little or no exercise' },
  light: { short: 'Lightly active', long: 'Lightly active (exercise 1–3 days a week)' },
  moderate: { short: 'Moderately active', long: 'Moderately active (3–5 days a week)' },
  active: { short: 'Active', long: 'Active (6–7 days a week)' },
  very_active: { short: 'Very active', long: 'Very active (hard training or a physical job)' },
}

export const bmiLabels: Record<BmiCategory, string> = {
  underweight: 'Underweight', normal: 'Normal weight', overweight: 'Overweight', obesity: 'Obesity',
}

/** A plain positive decimal; accepts a comma, which is what many phone keyboards offer. Null when it isn't one. */
export function parseDecimal(text: string): number | null {
  const clean = text.trim().replace(',', '.')
  const n = /^[\d.]+$/.test(clean) ? Number(clean) : NaN // digits and points only: no signs, no 1e3
  return Number.isNaN(n) ? null : n
}

/** How the 7-day average moved from the first to the last day given (oldest first), in words. */
export function averageChange(points: { measured_on: string; week_avg: number }[]): { since: string; text: string } | null {
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last || first === last) return null
  const change = Math.round((last.week_avg - first.week_avg) * 10) / 10
  const text = change === 0 ? 'no change' : `${change < 0 ? 'down' : 'up'} ${Math.abs(change)} kg`
  return { since: first.measured_on, text }
}

const dateOnly = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
export const formatDay = (iso: string) => dateOnly.format(new Date(`${iso}T00:00:00Z`))
