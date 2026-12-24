import { Card, CardContent } from '@/components/ui/card'
import type { BucketShare, Distribution } from '../data/insights-repo'
import { formatMoney } from '../domain/money'

const pct = (value: string, locale: string) => `${Number(value).toLocaleString(locale, { maximumFractionDigits: 1 })}%`
/** Bar width for a percentage, capped so an overspent bucket still fits. */
const width = (value: string | null) => `${Math.min(Number(value ?? 0), 100) * 0.85}%`

/** A savings target is a floor; every other bucket's target is a ceiling. */
function verdict(b: BucketShare) {
  const over = Number(b.spent_pct) > Number(b.target_pct)
  if (b.kind === 'savings') return Number(b.spent_pct) >= Number(b.target_pct) ? 'on target' : 'below target'
  return over ? 'over target' : 'within target'
}

/** Presentational: where the money went over the six complete months. Every sum and share comes from SQL. */
export function DistributionCard({ data }: { data: Distribution }) {
  const locale = navigator.language
  const money = (amount: string) => formatMoney(amount, data.baseCurrency, locale)
  const total = data.top[0]?.total_spent
  const income = data.buckets[0]?.income ?? '0.00'
  const buckets = data.buckets.filter((b) => Number(b.target_pct) > 0 || Number(b.spent) > 0)

  return (
    <Card>
      <CardContent>
        <section aria-labelledby="where-it-went" className="flex flex-col gap-3 text-sm">
          <h3 id="where-it-went" className="text-muted-foreground font-medium">Where it went</h3>
          {total === undefined ? (
            <p>No spending in the last 6 complete months yet.</p>
          ) : (
            <>
              <p>Last 6 complete months · {money(total)} spent of {money(income)} income</p>
              <ul aria-label="Spending by bucket" className="flex flex-col gap-2">
                {buckets.map((b) => (
                  <li key={b.bucket_id} aria-label={b.name} className="flex flex-col gap-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{b.name}</span>
                      <span className="tabular-nums">{money(b.spent)}</span>
                    </span>
                    <span className="text-muted-foreground">
                      {b.spent_pct === null
                        ? 'No income yet'
                        : `${pct(b.spent_pct, locale)} of income · target ${pct(b.target_pct, locale)} · ${verdict(b)}`}
                    </span>
                    <span aria-hidden="true" className="bg-muted relative h-3 rounded-[4px]">
                      <span className="absolute inset-y-0 left-0 rounded-r-[4px] bg-[var(--viz-fill)]" style={{ width: width(b.spent_pct) }} />
                      <span className="bg-foreground absolute inset-y-[-2px] w-0.5" style={{ left: width(b.target_pct) }} />
                    </span>
                  </li>
                ))}
              </ul>
              <h4 className="text-muted-foreground font-medium">Top categories</h4>
              <ol aria-label="Top categories" className="flex flex-col gap-1">
                {data.top.map((c) => (
                  <li key={c.category_id} className="flex items-baseline justify-between gap-2">
                    <span>{c.name} · <span className="text-muted-foreground">{c.bucket}</span></span>
                    <span className="tabular-nums">{money(c.spent)} · {pct(c.share_pct, locale)} of spending</span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      </CardContent>
    </Card>
  )
}
