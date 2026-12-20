import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { BudgetRepo } from '../data/budget-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import { financeKeys } from '../data/query-keys'
import { compareAmounts, formatMoney, shareOf } from '../domain/money'
import { MonthHeading } from '@/components/MonthHeading'
import { monthLabel, shiftMonth } from '@/lib/month'
import { BudgetLines } from './BudgetLines'
import { SpendingBars } from './SpendingBars'
import { TemplateCard } from './TemplateCard'

type Props = { repo: BudgetRepo; catalog: CatalogRepo; today?: string }

/** Container: month state, loading and writes. BudgetLines and SpendingBars are presentational. */
export function BudgetPage({ repo, catalog, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [busy, setBusy] = useState(false)
  const [confirmFill, setConfirmFill] = useState(false)
  const budget = useQuery({ queryKey: financeKeys.budget(month), queryFn: () => repo.loadMonth(month) })
  const cat = useQuery({ queryKey: financeKeys.catalog, queryFn: () => catalog.load() })
  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.budget(month) })
  const heading = <MonthHeading title="Budget" month={month} onChange={setMonth} />

  if (budget.isError || cat.isError) return <>{heading}<p role="alert">Could not load your budget.</p></>
  if (!budget.data || !cat.data) return <>{heading}<p aria-busy="true">Loading budget…</p></>

  const { bookId, budgetId, baseCurrency: base, rows, summary, shares, expected, previousHasPlan } = budget.data
  const locale = navigator.language
  const hasTemplate = cat.data.categories.some((c) => c.kind === 'expense' && !c.archived_at && c.plan_pct !== null)
  const run = async (write: () => Promise<void>) => {
    setBusy(true)
    try {
      await write()
      await refresh()
    } finally {
      setBusy(false)
      setConfirmFill(false)
    }
  }
  const start = (copy: boolean) => run(() => repo.startPlan(bookId, month, copy))
  const fill = () => run(() => repo.fillFromTemplate(bookId, month))
  const money = (amount: string) => formatMoney(amount, base, locale)
  const hasExpected = compareAmounts(expected.expected, '0') > 0
  const planned = summary?.planned_total ?? '0'

  return (
    <div className="flex flex-col gap-4">
      {heading}
      {hasExpected && (
        <p className="text-sm">
          Expected income {money(expected.expected)} · {money(expected.recorded)} recorded, {money(expected.upcoming)} still to come
        </p>
      )}
      {expected.unconverted > 0 && (
        <p role="status" className="text-destructive text-sm">
          {expected.unconverted} recurring income {expected.unconverted === 1 ? 'date has' : 'dates have'} no exchange rate yet, so{' '}
          {expected.unconverted === 1 ? 'it is' : 'they are'} not counted.
        </p>
      )}
      {hasExpected ? (
        <p className="text-muted-foreground text-sm">
          Planned {money(planned)} of {money(expected.expected)} expected income ·{' '}
          {compareAmounts(planned, expected.expected) > 0
            ? 'more than expected'
            : `${new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(shareOf(planned, expected.expected) ?? 0)} assigned`}
        </p>
      ) : summary && (
        <p className="text-muted-foreground text-sm">
          Planned {formatMoney(summary.planned_total, base, locale)} of {formatMoney(summary.income, base, locale)} income ·{' '}
          {summary.unallocated.startsWith('-')
            ? `${formatMoney(summary.unallocated.slice(1), base, locale)} more than income`
            : `${formatMoney(summary.unallocated, base, locale)} unallocated`}
        </p>
      )}
      <Card>
        <CardHeader className="flex flex-row items-baseline justify-between gap-2">
          <CardTitle>Plan</CardTitle>
          {budgetId && hasTemplate && !confirmFill && (
            <Button size="sm" variant="ghost" onClick={() => setConfirmFill(true)}>Fill from template</Button>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {budgetId && confirmFill && (
            <div className="bg-muted/40 flex flex-col items-start gap-2 rounded-lg border p-3 text-sm">
              <p>Categories in the template get expected income × their share. Others stay.</p>
              <div className="flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => void fill()}>Confirm fill</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmFill(false)}>Cancel</Button>
              </div>
            </div>
          )}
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
                {hasTemplate && (
                  <Button size="sm" disabled={busy} onClick={() => void fill()}>Start from template</Button>
                )}
                {previousHasPlan && (
                  <Button size="sm" variant={hasTemplate ? 'outline' : 'default'} disabled={busy} onClick={() => void start(true)}>
                    Copy {monthLabel(shiftMonth(month, -1))}'s plan
                  </Button>
                )}
                <Button size="sm" variant={previousHasPlan || hasTemplate ? 'outline' : 'default'} disabled={busy} onClick={() => void start(false)}>
                  Start an empty plan
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <TemplateCard
        buckets={cat.data.buckets}
        categories={cat.data.categories}
        onSave={async (categoryId, share) => {
          await catalog.updateCategory(categoryId, { plan_pct: share })
          await queryClient.invalidateQueries({ queryKey: financeKeys.catalog })
        }}
      />
      <Card>
        <CardHeader><CardTitle>Where it went</CardTitle></CardHeader>
        <CardContent>
          <SpendingBars rows={rows} categories={cat.data.categories} base={base} />
        </CardContent>
      </Card>
    </div>
  )
}
