import type { SupabaseClient } from '@supabase/supabase-js'
import { shiftMonth } from '../domain/ledger'
import { check, personalBook } from './db'
import type { MonthSummary } from './transactions-repo'

/** One category's month, from the budget_vs_actual view. Amounts are base-currency strings. */
export type BudgetRow = { category_id: string; planned: string; spent: string; remaining: string }
/** One bucket's month, from bucket_vs_target. Percentages of income; null when no income is logged. */
export type BucketShare = { bucket_id: string; target_pct: string; planned_pct: string | null; spent_pct: string | null }
export type BudgetMonth = {
  bookId: string
  baseCurrency: string
  budgetId: string | null
  rows: BudgetRow[]
  summary: MonthSummary | null
  shares: BucketShare[]
  previousHasPlan: boolean
}

/** Port for the Budget screen. Totals come from SQL views; the client never sums money. */
export type BudgetRepo = {
  loadMonth(month: string): Promise<BudgetMonth>
  startPlan(bookId: string, month: string, copyPrevious: boolean): Promise<void>
  setPlanned(bookId: string, budgetId: string, categoryId: string, planned: string): Promise<void>
}

const first = (month: string) => `${month}-01`

export function createBudgetRepo(db: SupabaseClient): BudgetRepo {
  const budgetId = async (bookId: string, month: string) =>
    check<{ id: string } | null>(
      await db.from('budgets').select('id').eq('book_id', bookId).eq('month', first(month)).maybeSingle(),
    )?.id ?? null

  return {
    async loadMonth(month) {
      const book = await personalBook(db)
      const [id, previousId, rows, summary, shares] = await Promise.all([
        budgetId(book.id, month),
        budgetId(book.id, shiftMonth(month, -1)),
        db
          .from('budget_vs_actual')
          .select('category_id, planned::text, spent::text, remaining::text')
          .eq('book_id', book.id)
          .eq('month', first(month)),
        db
          .from('month_summary')
          .select('income::text, planned_total::text, spent_total::text, unallocated::text')
          .eq('book_id', book.id)
          .eq('month', first(month))
          .maybeSingle(),
        db
          .from('bucket_vs_target')
          .select('bucket_id, target_pct::text, planned_pct::text, spent_pct::text')
          .eq('book_id', book.id)
          .eq('month', first(month)),
      ])
      const previousLines = previousId
        ? (await db.from('budget_lines').select('id', { count: 'exact', head: true }).eq('budget_id', previousId)).count
        : 0
      return {
        bookId: book.id,
        baseCurrency: book.base_currency,
        budgetId: id,
        rows: check<BudgetRow[]>(rows),
        summary: check<MonthSummary | null>(summary),
        shares: check<BucketShare[]>(shares),
        previousHasPlan: (previousLines ?? 0) > 0,
      }
    },

    async startPlan(bookId, month, copyPrevious) {
      const created = check<{ id: string }>(
        await db.from('budgets').upsert({ book_id: bookId, month: first(month) }, { onConflict: 'book_id,month' }).select('id').single(),
      )
      if (!copyPrevious) return
      const previousId = await budgetId(bookId, shiftMonth(month, -1))
      if (!previousId) return
      const lines = check<{ category_id: string; planned_amount: string }[]>(
        await db.from('budget_lines').select('category_id, planned_amount::text').eq('budget_id', previousId),
      )
      if (lines.length === 0) return
      check(await db.from('budget_lines').insert(lines.map((l) => ({ ...l, book_id: bookId, budget_id: created.id }))))
    },

    async setPlanned(bookId, budget, categoryId, planned) {
      check(
        await db
          .from('budget_lines')
          .upsert({ book_id: bookId, budget_id: budget, category_id: categoryId, planned_amount: planned }, { onConflict: 'budget_id,category_id' }),
      )
    },
  }
}
