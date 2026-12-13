import type { SupabaseClient } from '@supabase/supabase-js'
import { check, personalBook } from './db'

export type DebtKind = 'loan' | 'installment' | 'card'
/** One debt, from the debt_balance view. Money is in the debt's own currency, as exact strings. */
export type Debt = {
  debt_id: string
  name: string
  kind: DebtKind
  currency: string
  starting_balance: string
  installment_amount: string | null
  starts_on: string
  archived_at: string | null
  paid: string
  remaining: string
  installments_left: number | null
}
export type NewDebt = {
  name: string
  kind: DebtKind
  starting_balance: string
  currency: string
  starts_on: string
  installment_amount: string | null
}

/** Port for the Debts screen. Payments are expenses linked to the debt (Transactions). */
export type DebtsRepo = {
  load(): Promise<{ bookId: string; debts: Debt[] }>
  add(bookId: string, debt: NewDebt): Promise<void>
  archive(debtId: string): Promise<void>
}

const columns =
  'debt_id, name, kind, currency, starting_balance::text, installment_amount::text, starts_on, archived_at, paid::text, remaining::text, installments_left'

export function createDebtsRepo(db: SupabaseClient): DebtsRepo {
  return {
    async load() {
      const book = await personalBook(db)
      const debts = check<Debt[]>(await db.from('debt_balance').select(columns).eq('book_id', book.id).order('starts_on'))
      return { bookId: book.id, debts }
    },
    async add(bookId, debt) {
      check(await db.from('debts').insert({ book_id: bookId, ...debt }))
    },
    async archive(debtId) {
      check(await db.from('debts').update({ archived_at: new Date().toISOString() }).eq('id', debtId))
    },
  }
}
