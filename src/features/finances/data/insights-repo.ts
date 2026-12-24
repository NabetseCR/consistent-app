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

/** Port for the Insights screen. */
export type InsightsRepo = {
  health(): Promise<FinanceHealth>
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
  }
}
