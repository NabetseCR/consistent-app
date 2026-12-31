import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useId } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import type { BudgetRepo } from '../data/budget-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import type { FinanceHealth, InsightsRepo } from '../data/insights-repo'
import { financeKeys } from '../data/query-keys'
import type { ReviewsRepo } from '../data/reviews-repo'
import { formatMoney } from '../domain/money'
import { DistributionCard } from './DistributionCard'
import { ProjectionCard } from './ProjectionCard'
import { buildPrompt } from './review'
import { ReviewCard } from './ReviewCard'

type Props = {
  repo: InsightsRepo
  /** When given, the smart analysis shows first. Its prompt also uses the month's budget. */
  analysis?: { reviews: ReviewsRepo; budget: BudgetRepo; catalog: CatalogRepo }
  today?: string
}

/** Container: loads the health numbers. Every figure is computed in SQL; this only words them. */
export function InsightsPage({ repo, analysis, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const health = useQuery({ queryKey: financeKeys.health, queryFn: () => repo.health() })
  const distribution = useQuery({ queryKey: financeKeys.distribution, queryFn: () => repo.distribution() })
  const projection = useQuery({ queryKey: financeKeys.projection, queryFn: () => repo.projection() })
  const month = today.slice(0, 7)
  const budget = useQuery({
    queryKey: financeKeys.budget(month),
    queryFn: () => analysis?.budget.loadMonth(month) ?? Promise.resolve(null),
    enabled: !!analysis,
  })
  const catalog = useQuery({
    queryKey: financeKeys.catalog,
    queryFn: () => analysis?.catalog.load() ?? Promise.resolve(null),
    enabled: !!analysis,
  })
  // A failed read must not become "no data" in the prompt, so copying waits for all of them.
  const ready = distribution.data && projection.data && budget.data && catalog.data
  const heading = <h2 className="text-xl font-semibold">Insights</h2>

  if (health.isError) return <>{heading}<p role="alert">Could not load your insights.</p></>
  if (!health.data) return <>{heading}<p aria-busy="true">Loading insights…</p></>

  return (
    <div className="flex flex-col gap-4">
      {heading}
      {analysis && (budget.isError || catalog.isError) && <p role="alert">Could not prepare the smart analysis.</p>}
      {analysis && ready && (
        <ReviewCard
          repo={analysis.reviews}
          prompt={(previous) =>
            buildPrompt({
              today,
              health: health.data,
              distribution: distribution.data,
              projection: projection.data.months,
              budget: budget.data!.rows.map((r) => ({ ...r, name: catalog.data!.categories.find((c) => c.id === r.category_id)?.name ?? 'Other' })),
              previous,
            })
          }
        />
      )}
      <HealthCards health={health.data} />
      {distribution.isError && <p role="alert">Could not load where your money went.</p>}
      {distribution.data && <DistributionCard data={distribution.data} />}
      {projection.isError && <p role="alert">Could not load your balance ahead.</p>}
      {projection.data && <ProjectionCard baseCurrency={projection.data.baseCurrency} months={projection.data.months} />}
    </div>
  )
}

function HealthCards({ health: h }: { health: FinanceHealth }) {
  const locale = navigator.language
  const money = (amount: string) => formatMoney(amount, h.base_currency, locale)
  const pct = (value: string) => `${Number(value).toLocaleString(locale, { maximumFractionDigits: 1 })}%`

  return (
    <>
      <Stat title="Net worth" value={money(h.net_worth)}>
        <p>Accounts {money(h.balances_total)} minus debts {money(h.debts_total)}</p>
        {h.unconverted > 0 && (
          <p role="status" className="text-destructive">
            {h.unconverted === 1
              ? '1 account or debt has no exchange rate yet, so it is not in net worth.'
              : `${h.unconverted} accounts or debts have no exchange rate yet, so they are not in net worth.`}
          </p>
        )}
      </Stat>

      <Stat title="Savings rate">
        <Line label="This month">
          {h.savings_rate_month === null
            ? 'no income yet'
            : `${pct(h.savings_rate_month)} · you kept ${money(h.kept_month)} of ${money(h.income_month)}`}
        </Line>
        <Line label="Last 6 months">
          {h.savings_rate_6m === null
            ? 'no income yet'
            : `${pct(h.savings_rate_6m)} · you kept ${money(h.kept_6m)} of ${money(h.income_6m)}`}
        </Line>
        <Guide>What you kept is income minus expenses and debt payments. A common guide is 20% or more.</Guide>
      </Stat>

      <Stat
        title="Emergency fund"
        value={h.emergency_months === null ? undefined : `${Number(h.emergency_months).toLocaleString(locale, { maximumFractionDigits: 1 })} months of spending`}
      >
        {h.emergency_months === null ? (
          <p>Not enough spending in the last 6 months to tell.</p>
        ) : (
          <p>
            {money(h.liquid)} in cash, checking and savings; you spend about {money(h.monthly_spending)} a month.
          </p>
        )}
        <Guide>A common guide is 3 to 6 months.</Guide>
      </Stat>

      <Stat title="Debt payments">
        <Line label="This month">
          {h.debt_pct_month === null ? 'no income yet' : `${pct(h.debt_pct_month)} of income · ${money(h.debt_paid_month)}`}
        </Line>
        <Line label="Last 6 months">
          {h.debt_pct_6m === null ? 'no income yet' : `${pct(h.debt_pct_6m)} of income · ${money(h.debt_paid_6m)}`}
        </Line>
        <Guide>Lenders often look for debt payments under 36% of income.</Guide>
      </Stat>
    </>
  )
}

function Stat({ title, value, children }: { title: string; value?: string | undefined; children: ReactNode }) {
  const id = useId()
  return (
    <Card>
      <CardContent>
        <section aria-labelledby={id} className="flex flex-col gap-1 text-sm">
          <h3 id={id} className="text-muted-foreground font-medium">{title}</h3>
          {value !== undefined && <p className="text-2xl font-semibold tabular-nums">{value}</p>}
          {children}
        </section>
      </CardContent>
    </Card>
  )
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <span className="font-medium">{label}</span> {children}
    </p>
  )
}

function Guide({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>
}
