import { addDays } from '@/lib/month'
import type { ExerciseWeek } from '../data/exercise-repo'

const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** SPEC #10: one bar per week, newest first, one hue with direct labels (same form as the budget's spending bars). */
export function WeeklyMinutes({ thisWeek, weeks, count }: { thisWeek: string; weeks: ExerciseWeek[]; count: number }) {
  const minutesOf = new Map(weeks.map((w) => [w.week_start, w.minutes]))
  const rows = Array.from({ length: count }, (_, i) => {
    const start = addDays(thisWeek, -7 * i)
    return { start, minutes: minutesOf.get(start) ?? 0 }
  })
  const top = Math.max(...rows.map((r) => r.minutes), 1)
  return (
    <ul aria-label="Minutes per week" className="flex flex-col gap-1.5">
      {rows.map((r, i) => (
        <li key={r.start} className="grid grid-cols-[5rem_1fr] items-center gap-x-3 text-sm">
          <span className="text-muted-foreground">{i === 0 ? 'This week' : short.format(new Date(`${r.start}T00:00:00Z`))}</span>
          <span className="flex items-center gap-2">
            {r.minutes > 0 && (
              <span aria-hidden="true" className="h-4 rounded-r-[4px] bg-[var(--viz-fill)]" style={{ width: `calc((100% - 4.5rem) * ${r.minutes / top})` }} />
            )}
            <span className="whitespace-nowrap tabular-nums">{r.minutes} min</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
