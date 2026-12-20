import type { SupabaseClient } from '@supabase/supabase-js'
import { shiftMonth } from '@/lib/month'
import { check, personalBook } from './db'
import type { MonthSummary } from './transactions-repo'

/** One category's month, from the budget_vs_actual view. Amounts are base-currency strings. */
export type BudgetRow = { category_id: string; planned: string; spent: string; remaining: string }
/** One bucket's month, from budget_shares. Percentages of expected income; null when none is expected. */
export type BucketShare = { bucket_id: string; target_pct: string; planned_pct: string | null; spent_pct: string | null }
/** From expected_income: income recorded this month plus recurring income still to come, in base currency. */
export type ExpectedIncome = { recorded: string; upcoming: string; expected: string; unconverted: number }
/** How a category is planned in the template; null leaves it out. */
export type TemplatePlan = { way: 'share'; pct: string } | { way: 'fixed'; amount: string } | { way: 'recurring' }
/**
 * One active expense category, from template_lines. amount and pct (of expected income) are null outside the
 * template; pct is also null when nothing is expected. recurring is the month's recurring expenses in it.
 * total and total_pct repeat on every row.
 */
export type TemplateLine = {
  category_id: string
  way: TemplatePlan['way'] | null
  amount: string | null
  pct: string | null
  recurring: string
  unconverted: number
  total: string
  total_pct: string | null
}
export type BudgetMonth = {
  bookId: string
  baseCurrency: string
  budgetId: string | null
  rows: BudgetRow[]
  summary: MonthSummary | null
  shares: BucketShare[]
  expected: ExpectedIncome
  template: TemplateLine[]
  previousHasPlan: boolean
}

/** Port for the Budget screen. Totals come from SQL views; the client never sums money. */
export type BudgetRepo = {
  loadMonth(month: string): Promise<BudgetMonth>
  startPlan(bookId: string, month: string, copyPrevious: boolean): Promise<void>
  /** Creates the plan if needed; template categories get their template amount. */
  fillFromTemplate(bookId: string, month: string): Promise<void>
  setTemplate(categoryId: string, plan: TemplatePlan | null): Promise<void>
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
      const args = { p_book: book.id, p_month: first(month) }
      const [id, previousId, rows, summary, shares, expected, template] = await Promise.all([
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
        db.rpc('budget_shares', args).select('bucket_id, target_pct::text, planned_pct::text, spent_pct::text'),
        db.rpc('expected_income', args).select('recorded::text, upcoming::text, expected::text, unconverted').single(),
        db
          .rpc('template_lines', args)
          .select('category_id, way, amount::text, pct::text, recurring::text, unconverted, total::text, total_pct::text'),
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
        // The untyped client reads a set-returning rpc as one row; it returns every bucket.
        shares: check<BucketShare[]>({ data: shares.data as BucketShare[] | null, error: shares.error }),
        expected: check<ExpectedIncome>(expected),
        template: check<TemplateLine[]>({ data: template.data as TemplateLine[] | null, error: template.error }),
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

    async fillFromTemplate(bookId, month) {
      check(await db.rpc('plan_from_template', { p_book: bookId, p_month: first(month) }))
    },

    async setTemplate(categoryId, plan) {
      // One way per category: the others are cleared in the same write.
      const patch = {
        plan_pct: plan?.way === 'share' ? plan.pct : null,
        plan_amount: plan?.way === 'fixed' ? plan.amount : null,
        plan_recurring: plan?.way === 'recurring',
      }
      check(await db.from('categories').update(patch).eq('id', categoryId))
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
