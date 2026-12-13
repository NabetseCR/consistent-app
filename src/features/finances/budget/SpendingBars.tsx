import type { BudgetRow } from '../data/budget-repo'
import type { Category } from '../data/catalog-repo'
import { compareAmounts, formatMoney, shareOf } from '../domain/money'

/** Ranked horizontal bars, one hue: where the month's money went, largest first. */
export function SpendingBars({ rows, categories, base }: { rows: BudgetRow[]; categories: Category[]; base: string }) {
  const locale = navigator.language
  const spent = rows.filter((r) => compareAmounts(r.spent, '0') > 0).sort((a, b) => compareAmounts(b.spent, a.spent))
  const top = spent[0]?.spent
  if (!top) return <p className="text-muted-foreground text-sm">No spending logged this month.</p>
  const nameOf = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Unknown category'

  return (
    <ul aria-label="Spending by category" className="flex flex-col gap-2">
      {spent.map((r) => (
        <li key={r.category_id} className="grid grid-cols-[7rem_1fr] items-center gap-x-3 text-sm sm:grid-cols-[9rem_1fr]">
          <span className="truncate">{nameOf(r.category_id)}</span>
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 rounded-r-[4px] bg-[var(--viz-fill)]"
              style={{ width: `${(shareOf(r.spent, top) ?? 0) * 85}%` }}
            />
            <span className="tabular-nums">{formatMoney(r.spent, base, locale)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
