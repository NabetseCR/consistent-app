import { Link } from 'react-router'
import { Card, CardContent } from '@/components/ui/card'
import type { ProjectionMonth } from '../data/insights-repo'
import { compareAmounts, formatMoney } from '../domain/money'

const monthName = (month: string, locale: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(y, m - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
}

/** Presentational: the balance month by month from recurring items. Every sum comes from SQL (balance_projection). */
export function ProjectionCard({ baseCurrency, months }: { baseCurrency: string; months: ProjectionMonth[] }) {
  const locale = navigator.language
  const money = (amount: string) => formatMoney(amount, baseCurrency, locale)
  const first = months[0]
  const last = months.at(-1)
  const nothing = months.every((m) => compareAmounts(m.income, '0') === 0 && compareAmounts(m.outflow, '0') === 0)
  const belowZero = months.find((m) => compareAmounts(m.balance, '0') < 0)

  return (
    <Card>
      <CardContent>
        <section aria-labelledby="balance-ahead" className="flex flex-col gap-3 text-sm">
          <h3 id="balance-ahead" className="text-muted-foreground font-medium">Balance ahead</h3>
          {!first || !last || nothing ? (
            <p>
              No recurring items to project yet.{' '}
              <Link to="/finances/recurring" className="underline">Add them in Recurring</Link>
            </p>
          ) : (
            <>
              <p>
                By the end of {monthName(last.month, locale)} <span className="font-semibold">{money(last.balance)}</span>, from{' '}
                {money(first.start_balance)} today, with your recurring items.
              </p>
              {belowZero && (
                <p role="status" className="text-destructive">
                  Your balance goes below zero in {monthName(belowZero.month, locale)}.
                </p>
              )}
              {first.unconverted > 0 && (
                <p className="text-muted-foreground">
                  {first.unconverted === 1
                    ? '1 account or recurring item has no exchange rate yet, so it is left out.'
                    : `${first.unconverted} accounts or recurring items have no exchange rate yet, so they are left out.`}
                </p>
              )}
              <ul aria-label="Months ahead" className="flex flex-col divide-y">
                {months.map((m, i) => (
                  <li key={m.month} className="flex flex-col py-1.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{i === 0 ? `Rest of ${monthName(m.month, locale)}` : monthName(m.month, locale)}</span>
                      <span className="tabular-nums">{money(m.balance)}</span>
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {money(m.income)} in · {money(m.outflow)} out
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </CardContent>
    </Card>
  )
}
