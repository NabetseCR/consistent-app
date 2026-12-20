import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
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
  const [editing, setEditing] = useState<string | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.recurring })
  const rec = useQuery({ queryKey: financeKeys.recurring, queryFn: () => repo.load() })
  const cat = useQuery({ queryKey: financeKeys.catalog, queryFn: () => catalog.load() })
  const acc = useQuery({ queryKey: financeKeys.accounts, queryFn: () => accounts.load() })
  const dbt = useQuery({ queryKey: financeKeys.debts, queryFn: () => debts.load() })
  const gl = useQuery({ queryKey: financeKeys.goals, queryFn: () => goals.load() })
  const heading = <h2 className="text-xl font-semibold">Recurring</h2>

  if (rec.isError || cat.isError || acc.isError || dbt.isError || gl.isError) return <>{heading}<p role="alert">Could not load your recurring items.</p></>
  if (!rec.data || !cat.data || !acc.data || !dbt.data || !gl.data) return <>{heading}<p aria-busy="true">Loading recurring items…</p></>

  const allDebts = dbt.data.debts.map((d) => ({ id: d.debt_id, name: d.name, currency: d.currency, archived: !!d.archived_at }))
  const allGoals = gl.data.goals.map((g) => ({ id: g.goal_id, name: g.name, currency: g.currency, archived: !!g.archived_at }))
  // An edit also offers the debt or goal the item already pays, even if archived since.
  const optionsFor = (i?: RecurringItem): RecurringOptions => ({
    categories: cat.data.categories,
    accounts: acc.data.accounts,
    debts: allDebts.filter((d) => !d.archived || d.id === i?.debt_id),
    goals: allGoals.filter((g) => !g.archived || g.id === i?.goal_id),
  })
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
              {items.map((i) =>
                editing === i.id ? (
                  <li key={i.id} className="py-3">
                    <div className="bg-muted/40 rounded-lg border p-3">
                      <p className="text-muted-foreground mb-2 text-xs font-medium">Editing {i.name}</p>
                      <RecurringForm
                        options={optionsFor(i)}
                        today={today}
                        initial={i}
                        onCancel={() => setEditing(null)}
                        onSubmit={async (changed) => {
                          await repo.update(i.id, changed)
                          await refresh()
                          setEditing(null)
                        }}
                      />
                    </div>
                  </li>
                ) : (
                  <RecurringRow
                    key={i.id}
                    item={i}
                    names={names}
                    onEdit={() => setEditing(i.id)}
                    onPause={async () => {
                      await repo.setPaused(i.id, !i.paused)
                      await refresh()
                    }}
                    onDelete={async () => {
                      await repo.remove(i.id)
                      await refresh()
                    }}
                  />
                ),
              )}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>New recurring item</CardTitle></CardHeader>
        <CardContent>
          {hasAccount ? (
            <RecurringForm
              options={optionsFor()}
              today={today}
              onSubmit={async (item) => {
                await repo.add(bookId, item)
                await refresh()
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

function RecurringRow({ item: i, names, onEdit, onPause, onDelete }: {
  item: RecurringItem
  names: Map<string, string>
  onEdit: () => void
  onPause: () => Promise<void>
  onDelete: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const kind = i.kind === 'income' ? 'Income' : i.kind === 'transfer' ? 'Transfer' : 'Expense'
  const where = i.kind === 'transfer'
    ? [`${names.get(i.account_id) ?? 'Account'} → ${names.get(i.to_account_id ?? '') ?? 'Account'}`]
    : [names.get(i.account_id), names.get(i.category_id ?? ''), names.get(i.debt_id ?? i.goal_id ?? '')].filter(Boolean)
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
      <p className="text-muted-foreground text-xs">{[kind, ...where].join(' · ')}</p>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-xs">Transactions already recorded stay.</span>
          <Button size="sm" variant="destructive" onClick={() => void onDelete()}>Confirm delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
        </div>
      ) : (
        <div className="-ml-2 flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label={`Edit ${i.name}`} onClick={onEdit}>Edit</Button>
          <Button size="sm" variant="ghost" aria-label={`${i.paused ? 'Resume' : 'Pause'} ${i.name}`} onClick={() => void onPause()}>
            {i.paused ? 'Resume' : 'Pause'}
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Delete ${i.name}`} onClick={() => setConfirming(true)}>Delete</Button>
        </div>
      )}
    </li>
  )
}
