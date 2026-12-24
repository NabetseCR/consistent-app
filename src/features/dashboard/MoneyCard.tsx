import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Meter } from '@/components/Meter'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { AccountsRepo, BaseBalance } from '@/features/finances/data/accounts-repo'
import type { BudgetRepo, BudgetRow } from '@/features/finances/data/budget-repo'
import type { CatalogRepo } from '@/features/finances/data/catalog-repo'
import { financeKeys } from '@/features/finances/data/query-keys'
import { compareAmounts, formatMoney, shareOf } from '@/features/finances/domain/money'
import { monthLabel } from '@/lib/month'

type Props = { budget: BudgetRepo; catalog: CatalogRepo; accounts: AccountsRepo; today?: string }

const isZero = (amount: string) => compareAmounts(amount, '0') === 0
// remaining comes from budget_vs_actual; negative means over. Never computed here.
const isOver = (r: BudgetRow) => r.remaining.startsWith('-')
/** Over plan first, then spending with no plan, then the rest by how much of the plan is used. */
const rank = (r: BudgetRow) => (isZero(r.planned) ? 1 : isOver(r) ? 0 : 2)

/** Container: today's balances, then this month's spending against the budget, with over-budget categories first. */
export function MoneyCard({ budget, catalog, accounts, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const month = today.slice(0, 7)
  // The Budget screen's keys: what it shows, Home shows.
  const data = useQuery({ queryKey: financeKeys.budget(month), queryFn: () => budget.loadMonth(month) })
  const cat = useQuery({ queryKey: financeKeys.catalog, queryFn: () => catalog.load() })
  const balances = useQuery({ queryKey: financeKeys.balancesInBase, queryFn: () => accounts.inBase() })

  return (
    <Card role="region" aria-labelledby="money-heading">
      <CardHeader className="flex flex-row items-baseline justify-between gap-2">
        <h2 id="money-heading" className="text-lg font-semibold">Money</h2>
        <Link to="/finances/budget" className="text-muted-foreground text-xs underline-offset-2 hover:underline">Budget</Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {balances.isError && <p role="alert" className="text-sm">Could not load your balances.</p>}
        {balances.data && <Balances {...balances.data} />}
        {(data.isError || cat.isError) && <p role="alert" className="text-sm">Could not load this month’s budget.</p>}
        {data.data && cat.data && <Month month={month} data={data.data} names={new Map(cat.data.categories.map((c) => [c.id, c.name]))} />}
      </CardContent>
    </Card>
  )
}

/** Total in base currency, then each account in its own currency with its base equivalent. Sums come from SQL. */
function Balances({ baseCurrency, balances }: { baseCurrency: string; balances: BaseBalance[] }) {
  const locale = navigator.language
  if (balances.length === 0) {
    return (
      <p className="text-sm">
        No accounts yet. <Link to="/finances/setup" className="font-medium underline underline-offset-2">Add an account</Link>
      </p>
    )
  }
  const [{ total, unconverted }] = balances as [BaseBalance, ...BaseBalance[]]
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="tabular-nums">
        Total balance <span className="text-base font-semibold">{formatMoney(total, baseCurrency, locale)}</span>
      </p>
      <ul aria-label="Accounts" className="flex flex-col gap-1">
        {balances.map((b) => (
          <li key={b.account_id} aria-label={b.name} className="flex items-baseline justify-between gap-2">
            <span className="text-muted-foreground">{b.name}</span>
            <span className="tabular-nums">
              {formatMoney(b.balance, b.currency, locale)}
              {b.currency !== baseCurrency &&
                (b.balance_base === null ? ' · no rate' : ` ≈ ${formatMoney(b.balance_base, baseCurrency, locale)}`)}
            </span>
          </li>
        ))}
      </ul>
      {unconverted > 0 && (
        <p role="status" className="text-destructive">
          {unconverted} {unconverted === 1 ? 'account has' : 'accounts have'} no exchange rate yet, so{' '}
          {unconverted === 1 ? 'it is' : 'they are'} not in the total.
        </p>
      )}
    </div>
  )
}

type MonthProps = { month: string; data: Awaited<ReturnType<BudgetRepo['loadMonth']>>; names: Map<string, string> }

function Month({ month, data, names }: MonthProps) {
  const label = monthLabel(month)
  if (!data.budgetId || !data.summary) {
    return (
      <p className="text-sm">
        No budget for {label} yet. <Link to="/finances/budget" className="font-medium underline underline-offset-2">Plan it</Link>
      </p>
    )
  }
  const locale = navigator.language
  const money = (amount: string) => formatMoney(amount, data.baseCurrency, locale)
  const { spent_total: spent, planned_total: planned } = data.summary
  const shown = data.rows
    .filter((r) => !isZero(r.planned) || !isZero(r.spent))
    .sort((a, b) => rank(a) - rank(b) || (shareOf(b.spent, b.planned) ?? 0) - (shareOf(a.spent, a.planned) ?? 0))
  const over = shown.filter((r) => rank(r) < 2).length

  return (
    <>
      <div className="flex flex-col gap-1 text-sm">
        <span className="tabular-nums">
          {money(spent)} spent of {money(planned)} planned in {label}
        </span>
        <Meter
          label="Month budget"
          fill={isZero(planned) ? 0 : (shareOf(spent, planned) ?? 0)}
          over={compareAmounts(spent, planned) > 0}
          valueText={`${money(spent)} of ${money(planned)}`}
        />
        {over > 0 && (
          <span className="text-destructive font-medium">
            <span aria-hidden="true">⚠ </span>
            <span>{over} {over === 1 ? 'category' : 'categories'} over budget</span>
          </span>
        )}
      </div>
      <ul aria-label="Spending this month" className="flex flex-col gap-2.5">
        {shown.map((r) => {
          const name = names.get(r.category_id) ?? 'Category'
          const unplanned = isZero(r.planned)
          return (
            <li key={r.category_id} aria-label={name} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-medium">{name}</span>
              <span className="text-right text-xs tabular-nums">
                {unplanned ? (
                  <span className="text-destructive font-medium">Not planned · {money(r.spent)} spent</span>
                ) : isOver(r) ? (
                  <span className="text-destructive font-medium">
                    <span aria-hidden="true">⚠ </span>Over by {money(r.remaining.slice(1))}
                  </span>
                ) : (
                  <span className="text-muted-foreground">{money(r.spent)} spent · {money(r.remaining)} left</span>
                )}
              </span>
              <div className="col-span-2">
                <Meter
                  label={name}
                  fill={unplanned ? 1 : (shareOf(r.spent, r.planned) ?? 0)}
                  over={unplanned || isOver(r)}
                  valueText={`${money(r.spent)} of ${money(r.planned)}`}
                />
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
