import { monthGrid, monthLabel } from '@/lib/month'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayLabel = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })

/** The SPEC's "calendar of study days": one hue marks a day with study, a ring marks today. */
export function StudyCalendar({ month, studied, today }: { month: string; studied: ReadonlySet<string>; today: string }) {
  return (
    <table aria-label={`Study days in ${monthLabel(month)}`} className="w-full table-fixed text-center text-xs">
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
                    aria-label={`${dayLabel.format(new Date(`${date}T00:00:00Z`))}, ${studied.has(date) ? 'studied' : 'no study'}${date === today ? ', today' : ''}`}
                    className={`mx-auto flex size-8 items-center justify-center rounded-full tabular-nums ${
                      studied.has(date) ? 'bg-[var(--viz-fill)] font-medium text-white' : ''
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
