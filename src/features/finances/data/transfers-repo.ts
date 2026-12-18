import type { SupabaseClient } from '@supabase/supabase-js'
import { monthBounds } from '@/lib/month'
import { check, personalBook } from './db'

/**
 * Money moved between two of the owner's accounts. `amount` left the first
 * account in its currency; `to_amount` arrived in the second's, so a transfer
 * can cross currencies. Transfers are neither income nor spending.
 */
export type Transfer = {
  id: string
  occurred_on: string
  amount: string
  currency: string
  to_amount: string
  account_id: string
  to_account_id: string
  note: string | null
}
/** fx_quote is the source currency's rate, which the table requires; no total uses it for a transfer. */
export type NewTransfer = Omit<Transfer, 'id'> & { fx_quote: string }

/** Port for the Transfers card. */
export type TransfersRepo = {
  loadMonth(month: string): Promise<{ bookId: string; transfers: Transfer[] }>
  add(bookId: string, transfer: NewTransfer): Promise<void>
  remove(id: string): Promise<void>
}

// ::text keeps numeric exact; PostgREST would otherwise send floats.
const columns = 'id, occurred_on, amount::text, currency, to_amount::text, account_id, to_account_id, note'

export function createTransfersRepo(db: SupabaseClient): TransfersRepo {
  return {
    async loadMonth(month) {
      const book = await personalBook(db)
      const { from, to } = monthBounds(month)
      const transfers = check<Transfer[]>(
        await db
          .from('transactions')
          .select(columns)
          .eq('book_id', book.id)
          .eq('kind', 'transfer')
          .gte('occurred_on', from)
          .lt('occurred_on', to)
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false }),
      )
      return { bookId: book.id, transfers }
    },
    async add(bookId, transfer) {
      check(await db.from('transactions').insert({ book_id: bookId, kind: 'transfer', ...transfer }))
    },
    async remove(id) {
      check(await db.from('transactions').delete().eq('id', id))
    },
  }
}
