import { useState } from 'react'
import { Input } from '@/components/ui/input'
import type { BucketShare, BudgetRow } from '../data/budget-repo'
import type { Bucket, Category } from '../data/catalog-repo'
import { amountErrors } from '../amount-errors'
import { compareAmounts, formatMoney, parseAmount, shareOf } from '../domain/money'

type Props = {
  buckets: Bucket[]
  categories: Category[]
  rows: BudgetRow[]
  shares: BucketShare[]
  base: string
  onSave: (categoryId: string, planned: string) => Promise<void>
}

const ZERO: BudgetRow = { category_id: '', planned: '0', spent: '0', remaining: '0' }
// The view sends coalesce(x, 0) as '0', so compare by value, never by string.
const isZero = (amount: string) => compareAmounts(amount, '0') === 0

/** Plan editor: one planned input per expense category, with a meter of spending against it. */
export function BudgetLines({ buckets, categories, rows, shares, base, onSave }: Props) {
  const locale = navigator.language
  const [error, setError] = useState<string | null>(null)
  const byCategory = new Map(rows.map((r) => [r.category_id, r]))
  const shown = categories.filter((c) => c.kind === 'expense' && (!c.archived_at || byCategory.has(c.id)))
  const plain = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const percent = (value: string) => `${pct.format(value as Intl.StringNumericLiteral)}%`
  const shareOfBucket = new Map(shares.map((b) => [b.bucket_id, b]))

  async function save(category: Category, current: string, input: string) {
    const parsed = input.trim() ? parseAmount(input, locale) : ({ ok: true, value: '0.00' } as const)
    if (!parsed.ok) {
      const message = parsed.error === 'negative' ? "Planned amounts can't be negative." : amountErrors[parsed.error]
      return setError(`${category.name}: ${message}`)
    }
    setError(null)
    if (compareAmounts(parsed.value, current) === 0) return
    try {
      await onSave(category.id, parsed.value)
    } catch (e) {
      setError(`${category.name}: ${(e as Error).message}`)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      {buckets.map((bucket) => {
        const inBucket = shown.filter((c) => c.bucket_id === bucket.id)
        if (inBucket.length === 0) return null
        return (
          <fieldset key={bucket.id} aria-label={bucket.name} className="flex flex-col gap-3">
            <legend className="mb-1 text-xs">
              <span className="text-muted-foreground font-medium uppercase">{bucket.name}</span>
              <BucketTarget share={shareOfBucket.get(bucket.id)} warnAbove={bucket.kind !== 'savings'} percent={percent} />
            </legend>
            {inBucket.map((c) => {
              const row = byCategory.get(c.id) ?? ZERO
              const unplanned = isZero(row.planned)
              const quiet = unplanned && isZero(row.spent)
              const over = !quiet && row.remaining.startsWith('-')
              const fill = unplanned ? (quiet ? 0 : 1) : Math.min(shareOf(row.spent, row.planned) ?? 0, 1)
              const spent = formatMoney(row.spent, base, locale)
              return (
                <div key={c.id} className="grid grid-cols-[1fr_7rem] items-center gap-x-3 gap-y-1 text-sm">
                  <span>
                    <span className="font-medium">{c.name}</span>
                    {!isZero(row.spent) && <span className="text-muted-foreground text-xs"> · {spent} spent</span>}
                  </span>
                  <Input
                    key={row.planned}
                    aria-label={`Planned for ${c.name}`}
                    inputMode="decimal"
                    placeholder="0.00"
                    className="h-8 w-full text-right tabular-nums"
                    defaultValue={unplanned ? '' : plain.format(row.planned as Intl.StringNumericLiteral)}
                    onBlur={(e) => void save(c, row.planned, e.currentTarget.value)}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                  {!quiet && (
                    <>
                      <div
                        role="meter"
                        aria-label={c.name}
                        aria-valuemin={0}
                        aria-valuemax={1}
                        aria-valuenow={fill}
                        aria-valuetext={`${spent} of ${formatMoney(row.planned, base, locale)}`}
                        className="h-2 overflow-hidden rounded-full bg-[var(--viz-track)]"
                      >
                        <div
                          className={`h-full rounded-full ${over ? 'bg-[var(--viz-over)]' : 'bg-[var(--viz-fill)]'}`}
                          style={{ width: `${fill * 100}%` }}
                        />
                      </div>
                      <span className="text-right text-xs tabular-nums">
                        {over ? (
                          <span className="text-destructive font-medium">
                            <span aria-hidden="true">⚠ </span>
                            <span>Over by {formatMoney(row.remaining.slice(1), base, locale)}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">{formatMoney(row.remaining, base, locale)} left</span>
                        )}
                      </span>
                    </>
                  )}
                </div>
              )
            })}
          </fieldset>
        )
      })}
    </div>
  )
}

/** "Planned 63% · spent 15% of income · target 50%": the 50/30/20 check, from bucket_vs_target. */
function BucketTarget({ share, warnAbove, percent }: { share: BucketShare | undefined; warnAbove: boolean; percent: (v: string) => string }) {
  if (!share) return null
  if (share.planned_pct === null || share.spent_pct === null) {
    return <span className="text-muted-foreground"> · Target {percent(share.target_pct)} · log income to see shares</span>
  }
  // Percentages, not money: comparing them as numbers is fine.
  const above = warnAbove && Number(share.planned_pct) > Number(share.target_pct)
  return (
    <span className="text-muted-foreground">
      {' · '}Planned {percent(share.planned_pct)} · spent {percent(share.spent_pct)} of income · target {percent(share.target_pct)}
      {above && (
        <span className="text-destructive font-medium">
          {' '}<span aria-hidden="true">⚠ </span><span>Above target</span>
        </span>
      )}
    </span>
  )
}
