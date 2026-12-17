import type { SupabaseClient } from '@supabase/supabase-js'
import { monthBounds } from '@/lib/month'
import { check, personalBook } from './db'

export type TxKind = 'income' | 'expense'
/** Money columns are exact decimal strings, never JSON numbers. */
export type Transaction = {
  id: string
  kind: TxKind
  occurred_on: string
  amount: string
  currency: string
  /** "1 base = <fx_quote> currency", as typed; amount_base = amount / fx_quote. */
  fx_quote: string
  amount_base: string
  category_id: string
  account_id: string | null
  /** Set when this expense pays down a debt or funds a goal (never both). */
  debt_id: string | null
  goal_id: string | null
  /** The trip this belongs to; its amount_base counts in that trip's budget. */
  trip_id: string | null
  note: string | null
}
export type NewTransaction = Omit<Transaction, 'id' | 'amount_base'>
export type MonthSummary = { income: string; planned_total: string; spent_total: string; unallocated: string }
export type MonthLedger = { bookId: string; baseCurrency: string; transactions: Transaction[]; summary: MonthSummary | null }

/** Port for the Transactions screen: income and expenses, which may be linked to a debt or goal. */
export type TransactionsRepo = {
  loadMonth(month: string): Promise<MonthLedger>
  add(bookId: string, tx: NewTransaction): Promise<void>
  /** Replaces every editable field. The book never changes. */
  update(id: string, tx: NewTransaction): Promise<void>
  remove(id: string): Promise<void>
}

// ::text keeps numeric exact; PostgREST would otherwise send floats.
const txColumns =
  'id, kind, occurred_on, amount::text, currency, fx_quote::text, amount_base::text, category_id, account_id, debt_id, goal_id, trip_id, note'
const summaryColumns = 'income::text, planned_total::text, spent_total::text, unallocated::text'

export function createTransactionsRepo(db: SupabaseClient): TransactionsRepo {
  return {
    async loadMonth(month) {
      const book = await personalBook(db)
      const { from, to } = monthBounds(month)
      const [transactions, summary] = await Promise.all([
        db
          .from('transactions')
          .select(txColumns)
          .eq('book_id', book.id)
          .in('kind', ['income', 'expense'])
          .gte('occurred_on', from)
          .lt('occurred_on', to)
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false }),
        db.from('month_summary').select(summaryColumns).eq('book_id', book.id).eq('month', from).maybeSingle(),
      ])
      return {
        bookId: book.id,
        baseCurrency: book.base_currency,
        transactions: check<Transaction[]>(transactions),
        summary: check<MonthSummary | null>(summary),
      }
    },
    async add(bookId, tx) {
      check(await db.from('transactions').insert({ book_id: bookId, ...tx }))
    },
    async update(id, tx) {
      // RLS turns a forbidden or missing row into "0 rows updated", not an error.
      const rows = check<{ id: string }[]>(await db.from('transactions').update(tx).eq('id', id).select('id'))
      if (rows.length === 0) throw new Error('Could not save: this transaction no longer exists.')
    },
    async remove(id) {
      check(await db.from('transactions').delete().eq('id', id))
    },
  }
}
