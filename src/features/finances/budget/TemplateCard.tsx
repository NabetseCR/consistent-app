import { useState } from 'react'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { amountErrors } from '../amount-errors'
import type { TemplateLine, TemplatePlan } from '../data/budget-repo'
import type { Bucket, Category } from '../data/catalog-repo'
import { amountInput, formatMoney, parseAmount } from '../domain/money'

type Props = {
  buckets: Bucket[]
  categories: Category[]
  lines: TemplateLine[]
  base: string
  onSave: (categoryId: string, plan: TemplatePlan | null) => Promise<void>
}
type Way = TemplatePlan['way']

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

/** '12.5' or '12,5' → '12.50'; anything outside 0–100 with 2 decimals is an error (null). */
function parseShare(input: string): string | null {
  const text = input.trim().replace(',', '.')
  const [whole = '', fraction = '', ...rest] = text.split('.')
  const digits = /^\d+$/
  if (rest.length > 0 || !digits.test(whole) || whole.length > 3) return null
  if (text.includes('.') && (!digits.test(fraction) || fraction.length > 2)) return null
  const value = `${Number(whole)}.${fraction.padEnd(2, '0')}`
  return Number(value) > 100 ? null : value
}

/**
 * The budget template: each expense category planned as a fixed amount, a share of expected income, or its
 * recurring expenses, always shown as both an amount and a share. Amounts and totals come from template_lines.
 * Presentational.
 */
export function TemplateCard({ buckets, categories, lines, base, onSave }: Props) {
  const locale = navigator.language
  const [error, setError] = useState<string | null>(null)
  // A way picked whose value is not typed yet.
  const [drafts, setDrafts] = useState<Record<string, Way>>({})
  const byCategory = new Map(lines.map((l) => [l.category_id, l]))
  const shown = categories.filter((c) => byCategory.has(c.id))
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false })
  const percent = (value: string) => `${pct.format(value as Intl.StringNumericLiteral)}%`
  const money = (amount: string) => formatMoney(amount, base, locale)
  const total = lines[0]

  async function save(category: Category, plan: TemplatePlan | null) {
    setError(null)
    try {
      await onSave(category.id, plan)
      setDrafts((d) => {
        const rest = { ...d }
        delete rest[category.id]
        return rest
      })
    } catch (e) {
      setError(`${category.name}: ${(e as Error).message}`)
    }
  }

  function pick(category: Category, line: TemplateLine, way: Way | '') {
    if (way === '') return save(category, null)
    if (way === 'recurring') return save(category, { way })
    // Switching keeps what the category already plans, as an amount or as a share.
    if (way === 'fixed' && line.amount !== null) return save(category, { way, amount: line.amount })
    if (way === 'share' && line.pct !== null) return save(category, { way, pct: line.pct })
    setDrafts((d) => ({ ...d, [category.id]: way }))
  }

  function typed(category: Category, line: TemplateLine, way: 'fixed' | 'share', input: string) {
    if (!input.trim()) return
    if (way === 'share') {
      const value = parseShare(input)
      if (value === null) return setError(`${category.name}: Enter a share from 0 to 100, with at most 2 decimals.`)
      if (value !== line.pct || line.way !== 'share') void save(category, { way, pct: value })
      return
    }
    const parsed = parseAmount(input, locale)
    if (!parsed.ok) {
      const message = parsed.error === 'negative' ? "Amounts can't be negative." : amountErrors[parsed.error]
      return setError(`${category.name}: ${message}`)
    }
    if (parsed.value !== line.amount || line.way !== 'fixed') void save(category, { way, amount: parsed.value })
  }

  return (
    <Card role="region" aria-labelledby="template-heading">
      <CardHeader>
        <h3 id="template-heading" className="font-semibold">Template</h3>
        <p className="text-muted-foreground text-sm">
          Plan each category as a fixed amount, a share of expected income, or its recurring expenses. Start or
          fill a month's plan from it.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        {buckets.map((bucket) => {
          const inBucket = shown.filter((c) => c.bucket_id === bucket.id)
          if (inBucket.length === 0) return null
          return (
            <fieldset key={bucket.id} aria-label={`Template for ${bucket.name}`} className="flex flex-col gap-3">
              <legend className="text-muted-foreground mb-1 text-xs font-medium uppercase">{bucket.name}</legend>
              {inBucket.map((c) => {
                const line = byCategory.get(c.id) as TemplateLine
                const way = drafts[c.id] ?? line.way
                const hasRecurring = line.way === 'recurring' || line.recurring !== '0.00' || line.unconverted > 0
                return (
                  <div key={c.id} className="flex flex-col gap-1 text-sm">
                    <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                      <span>{c.name}</span>
                      <select
                        aria-label={`How to plan ${c.name}`}
                        className={selectClass}
                        value={way ?? ''}
                        onChange={(e) => void pick(c, line, e.currentTarget.value as Way | '')}
                      >
                        <option value="">Not planned</option>
                        <option value="fixed">Fixed amount</option>
                        <option value="share">% of income</option>
                        {hasRecurring && <option value="recurring">Recurring expenses ({money(line.recurring)})</option>}
                      </select>
                    </div>
                    {(way === 'fixed' || way === 'share') && (
                      <div className="flex items-center justify-end gap-2">
                        <Input
                          key={`${way}-${line.way}-${line.amount}`}
                          autoFocus={drafts[c.id] === way}
                          aria-label={`${way === 'fixed' ? 'Amount' : 'Share'} for ${c.name}`}
                          inputMode="decimal"
                          className="h-8 w-28 text-right tabular-nums"
                          defaultValue={
                            line.way !== way ? ''
                              : way === 'fixed' ? amountInput(line.amount as string, locale)
                              : pct.format(line.pct as Intl.StringNumericLiteral)
                          }
                          onBlur={(e) => typed(c, line, way, e.currentTarget.value)}
                          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        />
                        <span className="text-muted-foreground w-8">{way === 'fixed' ? base : '%'}</span>
                      </div>
                    )}
                    {line.way && line.amount !== null && !drafts[c.id] && (
                      <p className="text-muted-foreground text-right tabular-nums">
                        {money(line.amount)}
                        {line.pct !== null && ` · ${percent(line.pct)} of income`}
                        {line.way === 'recurring' && ', from recurring expenses'}
                      </p>
                    )}
                    {line.way === 'recurring' && line.unconverted > 0 && (
                      <p role="status" className="text-destructive text-right">
                        {line.unconverted} recurring {line.unconverted === 1 ? 'date has' : 'dates have'} no exchange rate yet, so{' '}
                        {line.unconverted === 1 ? 'it is' : 'they are'} not counted.
                      </p>
                    )}
                  </div>
                )
              })}
            </fieldset>
          )
        })}
        {total && (
          <p className="text-sm font-medium">
            <span>
              Template total {money(total.total)}
              {total.total_pct !== null && ` · ${percent(total.total_pct)} of expected income`}
            </span>
            {total.total_pct !== null && Number(total.total_pct) > 100 && (
              <span className="text-destructive">
                {' '}<span aria-hidden="true">⚠ </span><span>More than all of your expected income.</span>
              </span>
            )}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
