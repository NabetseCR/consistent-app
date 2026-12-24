import type { SupabaseClient } from '@supabase/supabase-js'
import { check, personalBook } from './db'

/**
 * The book's health numbers from finance_health, all computed in SQL. Money is
 * in base currency as exact strings; rates are percentages, null when there is
 * no income (or spending) to divide by.
 */
export type FinanceHealth = {
  base_currency: string
  balances_total: string
  debts_total: string
  net_worth: string
  unconverted: number
  income_month: string
  kept_month: string
  savings_rate_month: string | null
  debt_paid_month: string
  debt_pct_month: string | null
  income_6m: string
  kept_6m: string
  savings_rate_6m: string | null
  debt_paid_6m: string
  debt_pct_6m: string | null
  liquid: string
  monthly_spending: string
  emergency_months: string | null
}

/** One bucket over the six complete months: spending as a share of income (null with no income). */
export type BucketShare = {
  bucket_id: string
  name: string
  kind: string
  target_pct: string
  spent: string
  spent_pct: string | null
  income: string
}

/** A category among the top spenders over the six complete months, as a share of all spending. */
export type TopCategory = {
  category_id: string
  name: string
  bucket: string
  spent: string
  share_pct: string
  total_spent: string
  rank: number
}

/** One month of balance_projection: recurring items still to come, and the balance at the month's end. */
export type ProjectionMonth = {
  month: string
  income: string
  outflow: string
  net: string
  balance: string
  start_balance: string
  unconverted: number
}

export type Distribution = { baseCurrency: string; buckets: BucketShare[]; top: TopCategory[] }

/** Port for the Insights screen. */
export type InsightsRepo = {
  health(): Promise<FinanceHealth>
  distribution(): Promise<Distribution>
  projection(): Promise<{ baseCurrency: string; months: ProjectionMonth[] }>
}

const columns = [
  'base_currency', 'balances_total::text', 'debts_total::text', 'net_worth::text', 'unconverted',
  'income_month::text', 'kept_month::text', 'savings_rate_month::text', 'debt_paid_month::text', 'debt_pct_month::text',
  'income_6m::text', 'kept_6m::text', 'savings_rate_6m::text', 'debt_paid_6m::text', 'debt_pct_6m::text',
  'liquid::text', 'monthly_spending::text', 'emergency_months::text',
].join(', ')

export function createInsightsRepo(db: SupabaseClient): InsightsRepo {
  return {
    async health() {
      const book = await personalBook(db)
      const rows = await db.rpc('finance_health', { p_book: book.id }).select(columns).single()
      return check<FinanceHealth>({ data: rows.data as FinanceHealth | null, error: rows.error })
    },
    async distribution() {
      const book = await personalBook(db)
      const [buckets, top] = await Promise.all([
        db.rpc('bucket_distribution', { p_book: book.id })
          .select('bucket_id, name, kind, target_pct::text, spent::text, spent_pct::text, income::text'),
        db.rpc('top_categories', { p_book: book.id, p_limit: 5 })
          .select('category_id, name, bucket, spent::text, share_pct::text, total_spent::text, rank'),
      ])
      // The untyped client reads a set-returning rpc as one row; each returns every row.
      return {
        baseCurrency: book.base_currency,
        buckets: check<BucketShare[]>({ data: buckets.data as BucketShare[] | null, error: buckets.error }),
        top: check<TopCategory[]>({ data: top.data as TopCategory[] | null, error: top.error }),
      }
    },
    async projection() {
      const book = await personalBook(db)
      const rows = await db
        .rpc('balance_projection', { p_book: book.id, p_months: 6 })
        .select('month, income::text, outflow::text, net::text, balance::text, start_balance::text, unconverted')
      // The untyped client reads a set-returning rpc as one row; it returns every month.
      return { baseCurrency: book.base_currency, months: check<ProjectionMonth[]>({ data: rows.data as ProjectionMonth[] | null, error: rows.error }) }
    },
  }
}
