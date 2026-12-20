import { useState } from 'react'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { Bucket, Category } from '../data/catalog-repo'

type Props = {
  buckets: Bucket[]
  categories: Category[]
  onSave: (categoryId: string, share: string | null) => Promise<void>
}

/** '12.5' or '12,5' → '12.50'; '' → null; anything else outside 0–100 with 2 decimals is an error. */
function parseShare(input: string): { ok: true; value: string | null } | { ok: false } {
  const text = input.trim().replace(',', '.')
  if (!text) return { ok: true, value: null }
  const [whole = '', fraction = '', ...rest] = text.split('.')
  const digits = /^\d+$/
  if (rest.length > 0 || !digits.test(whole) || whole.length > 3) return { ok: false }
  if (text.includes('.') && (!digits.test(fraction) || fraction.length > 2)) return { ok: false }
  const value = `${Number(whole)}.${fraction.padEnd(2, '0')}`
  return Number(value) > 100 ? { ok: false } : { ok: true, value }
}

// Shares are percentages, not money: hundredths as integers keep the total exact.
const hundredths = (share: string) => Math.round(Number(share) * 100)

/** The budget template: each expense category's share of income, and their total. Presentational. */
export function TemplateCard({ buckets, categories, onSave }: Props) {
  const locale = navigator.language
  const [error, setError] = useState<string | null>(null)
  const shown = categories.filter((c) => c.kind === 'expense' && !c.archived_at)
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false })
  const total = shown.reduce((sum, c) => sum + (c.plan_pct === null ? 0 : hundredths(c.plan_pct)), 0)

  async function save(category: Category, input: string) {
    const parsed = parseShare(input)
    if (!parsed.ok) return setError(`${category.name}: Enter a share from 0 to 100, with at most 2 decimals.`)
    setError(null)
    if (parsed.value === category.plan_pct) return
    try {
      await onSave(category.id, parsed.value)
    } catch (e) {
      setError(`${category.name}: ${(e as Error).message}`)
    }
  }

  return (
    <Card role="region" aria-labelledby="template-heading">
      <CardHeader>
        <h3 id="template-heading" className="font-semibold">Template</h3>
        <p className="text-muted-foreground text-sm">
          Each category's share of expected income. Start or fill a month's plan from it.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        {buckets.map((bucket) => {
          const inBucket = shown.filter((c) => c.bucket_id === bucket.id)
          if (inBucket.length === 0) return null
          return (
            <fieldset key={bucket.id} aria-label={`Template for ${bucket.name}`} className="flex flex-col gap-2">
              <legend className="text-muted-foreground mb-1 text-xs font-medium uppercase">{bucket.name}</legend>
              {inBucket.map((c) => (
                <label key={c.id} className="grid grid-cols-[1fr_5rem_1rem] items-center gap-2 text-sm">
                  <span>{c.name}</span>
                  <Input
                    key={c.plan_pct ?? ''}
                    aria-label={`Share for ${c.name}`}
                    inputMode="decimal"
                    placeholder="—"
                    className="h-8 w-full text-right tabular-nums"
                    defaultValue={c.plan_pct === null ? '' : pct.format(c.plan_pct as Intl.StringNumericLiteral)}
                    onBlur={(e) => void save(c, e.currentTarget.value)}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                  <span className="text-muted-foreground">%</span>
                </label>
              ))}
            </fieldset>
          )
        })}
        <p className="text-sm font-medium">
          <span>Template total {pct.format(total / 100)}% of income</span>
          {total > 10000 && (
            <span className="text-destructive">
              {' '}<span aria-hidden="true">⚠ </span><span>More than all of your income.</span>
            </span>
          )}
        </p>
      </CardContent>
    </Card>
  )
}
