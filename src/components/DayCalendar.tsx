import { monthGrid, monthLabel } from '@/lib/month'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayLabel = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })

type Props = {
  /** Names the table, e.g. "Study days" → "Study days in December 2026". */
  caption: string
  month: string
  marked: ReadonlySet<string>
  today: string
  /** How a day reads to a screen reader, e.g. ['studied', 'no study']. */
  states: readonly [marked: string, unmarked: string]
}

/** A month of days: one hue marks a day (studied, habit complete), a ring marks today. */
export function DayCalendar({ caption, month, marked, today, states }: Props) {
  return (
    <table aria-label={`${caption} in ${monthLabel(month)}`} className="w-full table-fixed text-center text-xs">
      <thead>
        <tr>
          {weekdays.map((d) => (
            <th key={d} scope="col" className="text-muted-foreground pb-1 font-normal">
              <abbr title={d} className="no-underline">{d.slice(0, 1)}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {monthGrid(month).map((week, w) => (
          <tr key={w}>
            {week.map((date, d) =>
              date ? (
                <td key={date} className="p-0.5">
                  <span
                    aria-label={`${dayLabel.format(new Date(`${date}T00:00:00Z`))}, ${marked.has(date) ? states[0] : states[1]}${date === today ? ', today' : ''}`}
                    className={`mx-auto flex size-8 items-center justify-center rounded-full tabular-nums ${
                      marked.has(date) ? 'bg-[var(--viz-fill)] font-medium text-white' : ''
                    } ${date === today ? 'ring-foreground ring-2 ring-offset-1' : ''}`}
                  >
                    {Number(date.slice(8))}
                  </span>
                </td>
              ) : (
                <td key={`pad-${d}`} />
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
