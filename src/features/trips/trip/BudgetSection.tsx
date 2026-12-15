import { useState } from 'react'
import { Meter } from '@/components/Meter'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { amountErrors } from '@/features/finances/amount-errors'
import { compareAmounts, formatMoney, parseAmount, shareOf, type ParseResult } from '@/features/finances/domain/money'
import type { BudgetCategory, TripBudgetRow } from '../data/trips-repo'

type Props = {
  /** The home currency: every amount here is already converted (trip_budget sums amount_base). */
  currency: string
  rows: TripBudgetRow[]
  categories: BudgetCategory[]
  /** Totals from trip_overview, summed in SQL. */
  totals: { planned: string; actual: string }
  onSet: (categoryId: string, planned: string) => Promise<void>
}

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const isZero = (amount: string) => compareAmounts(amount, '0') === 0
const isOver = (actual: string, planned: string) => compareAmounts(actual, planned) > 0

/** Parse message for a planned amount: same rules as the monthly budget, but "negative" reads as a plan. */
function plannedError(parsed: Extract<ParseResult, { ok: false }>) {
  return parsed.error === 'negative' ? "Planned amounts can't be negative." : amountErrors[parsed.error]
}

/** Trip budget: planned per category vs. expenses linked to the trip. */
export function BudgetSection({ currency, rows, categories, totals, onSet }: Props) {
  const locale = navigator.language
  const money = (amount: string) => formatMoney(amount, currency, locale)
  const plain = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const [error, setError] = useState<string | null>(null)

  async function save(row: TripBudgetRow, input: string) {
    const parsed = input.trim() ? parseAmount(input, locale) : ({ ok: true, value: '0.00' } as const)
    if (!parsed.ok) return setError(`${row.category_name}: ${plannedError(parsed)}`)
    setError(null)
    if (compareAmounts(parsed.value, row.planned) === 0) return
    try {
      await onSet(row.category_id, parsed.value)
    } catch (e) {
      setError(`${row.category_name}: ${(e as Error).message}`)
    }
  }

  const tripOver = isOver(totals.actual, totals.planned)
  const inBudget = new Set(rows.map((r) => r.category_id))

  return (
    <section aria-labelledby="trip-budget-heading" className="flex flex-col gap-3">
      <h3 id="trip-budget-heading" className="font-semibold">Budget</h3>
      <p className="text-muted-foreground text-sm">
        In {currency}. Expenses you log in Finances for this trip count here, each converted with its own rate.
      </p>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No budget yet. Plan what you expect to spend per category.</p>
      ) : (
        <>
          <div className="flex flex-col gap-1 text-sm">
            <span className="tabular-nums">
              {money(totals.actual)} spent of {money(totals.planned)} planned
            </span>
            <Meter
              label="Trip budget"
              fill={isZero(totals.planned) ? 1 : (shareOf(totals.actual, totals.planned) ?? 0)}
              over={tripOver}
              valueText={`${money(totals.actual)} of ${money(totals.planned)}`}
            />
            {tripOver && (
              <span className="text-destructive font-medium">
                <span aria-hidden="true">⚠ </span>
                <span>Over budget</span>
              </span>
            )}
          </div>
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          {rows.map((row) => {
            const unplanned = isZero(row.planned)
            const over = isOver(row.actual, row.planned)
            return (
              <div
                key={row.category_id}
                role="group"
                aria-label={row.category_name}
                className="grid grid-cols-[1fr_7rem] items-center gap-x-3 gap-y-1 text-sm"
              >
                <span className="font-medium">{row.category_name}</span>
                <Input
                  key={row.planned}
                  aria-label={`Planned for ${row.category_name}`}
                  inputMode="decimal"
                  placeholder="0.00"
                  className="h-8 w-full text-right tabular-nums"
                  defaultValue={unplanned ? '' : plain.format(row.planned as Intl.StringNumericLiteral)}
                  onBlur={(e) => void save(row, e.currentTarget.value)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                />
                <Meter
                  label={row.category_name}
                  fill={unplanned ? 1 : (shareOf(row.actual, row.planned) ?? 0)}
                  over={over}
                  valueText={`${money(row.actual)} of ${money(row.planned)}`}
                />
                <span className="text-right text-xs tabular-nums">
                  {unplanned ? (
                    <span className="text-destructive font-medium">Not planned</span>
                  ) : over ? (
                    <span className="text-destructive font-medium">
                      <span aria-hidden="true">⚠ </span>
                      <span>Over plan</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{money(row.actual)} spent</span>
                  )}
                </span>
              </div>
            )
          })}
        </>
      )}
      <AddLineForm categories={categories.filter((c) => !inBudget.has(c.id))} onAdd={onSet} />
    </section>
  )
}

function AddLineForm({ categories, onAdd }: { categories: BudgetCategory[]; onAdd: Props['onSet'] }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form)
    const categoryId = String(data.get('category') ?? '')
    if (!categoryId) return setError('Pick a category.')
    const parsed = parseAmount(String(data.get('amount') ?? ''), navigator.language)
    if (!parsed.ok) return setError(plannedError(parsed))
    if (isZero(parsed.value)) return setError('Enter an amount greater than 0.')
    setError(null)
    setBusy(true)
    try {
      await onAdd(categoryId, parsed.value)
      form.reset()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      aria-label="Add to budget"
      className="flex flex-wrap items-center gap-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void submit(e.currentTarget)
      }}
    >
      <select name="category" aria-label="Category" className={selectClass} defaultValue="">
        <option value="">Choose…</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <Input name="amount" aria-label="Planned amount" inputMode="decimal" placeholder="0.00" className="h-8 w-28" />
      <Button type="submit" size="sm" disabled={busy}>Add</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}
