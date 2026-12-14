import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { BudgetRepo } from '../data/budget-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import { financeKeys } from '../data/query-keys'
import { formatMoney } from '../domain/money'
import { MonthHeading } from '@/components/MonthHeading'
import { monthLabel, shiftMonth } from '@/lib/month'
import { BudgetLines } from './BudgetLines'
import { SpendingBars } from './SpendingBars'

type Props = { repo: BudgetRepo; catalog: CatalogRepo; today?: string }

/** Container: month state, loading and writes. BudgetLines and SpendingBars are presentational. */
export function BudgetPage({ repo, catalog, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [busy, setBusy] = useState(false)
  const budget = useQuery({ queryKey: financeKeys.budget(month), queryFn: () => repo.loadMonth(month) })
  const cat = useQuery({ queryKey: financeKeys.catalog, queryFn: () => catalog.load() })
  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.budget(month) })
  const heading = <MonthHeading title="Budget" month={month} onChange={setMonth} />

  if (budget.isError || cat.isError) return <>{heading}<p role="alert">Could not load your budget.</p></>
  if (!budget.data || !cat.data) return <>{heading}<p aria-busy="true">Loading budget…</p></>

  const { bookId, budgetId, baseCurrency: base, rows, summary, shares, previousHasPlan } = budget.data
  const locale = navigator.language
  const start = async (copy: boolean) => {
    setBusy(true)
    try {
      await repo.startPlan(bookId, month, copy)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {heading}
      {summary && (
        <p className="text-muted-foreground text-sm">
          Planned {formatMoney(summary.planned_total, base, locale)} of {formatMoney(summary.income, base, locale)} income ·{' '}
          {summary.unallocated.startsWith('-')
            ? `${formatMoney(summary.unallocated.slice(1), base, locale)} more than income`
            : `${formatMoney(summary.unallocated, base, locale)} unallocated`}
        </p>
      )}
      <Card>
        <CardHeader><CardTitle>Plan</CardTitle></CardHeader>
        <CardContent>
          {budgetId ? (
            <BudgetLines
              buckets={cat.data.buckets}
              categories={cat.data.categories}
              rows={rows}
              shares={shares}
              base={base}
              onSave={async (categoryId, planned) => {
                await repo.setPlanned(bookId, budgetId, categoryId, planned)
                await refresh()
              }}
            />
          ) : (
            <div className="flex flex-col items-start gap-3 text-sm">
              <p>No plan for {monthLabel(month)} yet.</p>
              <div className="flex flex-wrap gap-2">
                {previousHasPlan && (
                  <Button size="sm" disabled={busy} onClick={() => void start(true)}>
                    Copy {monthLabel(shiftMonth(month, -1))}'s plan
                  </Button>
                )}
                <Button size="sm" variant={previousHasPlan ? 'outline' : 'default'} disabled={busy} onClick={() => void start(false)}>
                  Start an empty plan
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Where it went</CardTitle></CardHeader>
        <CardContent>
          <SpendingBars rows={rows} categories={cat.data.categories} base={base} />
        </CardContent>
      </Card>
    </div>
  )
}
