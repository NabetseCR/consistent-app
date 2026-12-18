import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { AccountsRepo } from '../data/accounts-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import type { DebtsRepo } from '../data/debts-repo'
import type { GoalsRepo } from '../data/goals-repo'
import type { RecurringItem, RecurringRepo } from '../data/recurring-repo'
import { financeKeys } from '../data/query-keys'
import { describeRule } from '../domain/recurrence'
import { formatMoney } from '../domain/money'
import { RecurringForm, type RecurringOptions } from './RecurringForm'

type Props = {
  repo: RecurringRepo
  catalog: CatalogRepo
  accounts: AccountsRepo
  debts: DebtsRepo
  goals: GoalsRepo
  today?: string
}

/** Container: loading and writes. RecurringForm and RecurringRow are presentational. */
export function RecurringPage({ repo, catalog, accounts, debts, goals, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const queryClient = useQueryClient()
  const rec = useQuery({ queryKey: financeKeys.recurring, queryFn: () => repo.load() })
  const cat = useQuery({ queryKey: financeKeys.catalog, queryFn: () => catalog.load() })
  const acc = useQuery({ queryKey: financeKeys.accounts, queryFn: () => accounts.load() })
  const dbt = useQuery({ queryKey: financeKeys.debts, queryFn: () => debts.load() })
  const gl = useQuery({ queryKey: financeKeys.goals, queryFn: () => goals.load() })
  const heading = <h2 className="text-xl font-semibold">Recurring</h2>

  if (rec.isError || cat.isError || acc.isError || dbt.isError || gl.isError) return <>{heading}<p role="alert">Could not load your recurring items.</p></>
  if (!rec.data || !cat.data || !acc.data || !dbt.data || !gl.data) return <>{heading}<p aria-busy="true">Loading recurring items…</p></>

  const options: RecurringOptions = {
    categories: cat.data.categories,
    accounts: acc.data.accounts,
    debts: dbt.data.debts.filter((d) => !d.archived_at).map((d) => ({ id: d.debt_id, name: d.name, currency: d.currency })),
    goals: gl.data.goals.filter((g) => !g.archived_at).map((g) => ({ id: g.goal_id, name: g.name, currency: g.currency })),
  }
  const names = new Map<string, string>([
    ...acc.data.accounts.map((a) => [a.id, a.name] as const),
    ...cat.data.categories.map((c) => [c.id, c.name] as const),
    ...dbt.data.debts.map((d) => [d.debt_id, `Pays ${d.name}`] as const),
    ...gl.data.goals.map((g) => [g.goal_id, `Funds ${g.name}`] as const),
  ])
  const { bookId, items } = rec.data
  const hasAccount = acc.data.accounts.some((a) => !a.archived_at)

  return (
    <div className="flex flex-col gap-4">
      {heading}
      <p className="text-muted-foreground text-sm">
        Salary, rent, subscriptions, loan payments. Each one is suggested on its due date, and you confirm it.
      </p>
      <Card>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-muted-foreground text-sm">No recurring items yet. Add your salary or rent below.</p>
          ) : (
            <ul aria-label="Recurring items" className="flex flex-col divide-y">
              {items.map((i) => <RecurringRow key={i.id} item={i} names={names} />)}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>New recurring item</CardTitle></CardHeader>
        <CardContent>
          {hasAccount ? (
            <RecurringForm
              options={options}
              today={today}
              onSubmit={async (item) => {
                await repo.add(bookId, item)
                await queryClient.invalidateQueries({ queryKey: financeKeys.recurring })
              }}
            />
          ) : (
            <p className="text-muted-foreground text-sm">
              Add an account in{' '}
              <Link to="/finances/setup" className="text-foreground underline">Setup</Link> first: every recurring item moves
              money in or out of one.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function RecurringRow({ item: i, names }: { item: RecurringItem; names: Map<string, string> }) {
  const where = [names.get(i.account_id), names.get(i.category_id), names.get(i.debt_id ?? i.goal_id ?? '')].filter(Boolean)
  return (
    <li aria-label={i.name} className="flex flex-col gap-1 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-medium">{i.name}</span>
        <span className="tabular-nums">{formatMoney(i.amount, i.currency, navigator.language)}</span>
      </div>
      <p className="text-muted-foreground text-xs">
        {describeRule(i)}
        {i.paused && ' · Paused'}
      </p>
      <p className="text-muted-foreground text-xs">{[i.kind === 'income' ? 'Income' : 'Expense', ...where].join(' · ')}</p>
    </li>
  )
}
