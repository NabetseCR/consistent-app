import type { SupabaseClient } from '@supabase/supabase-js'
import type { AccountKind } from '../domain/currencies'
import { check, personalBook } from './db'

export type Account = { id: string; name: string; currency: string; kind: AccountKind; archived_at: string | null }
/**
 * From the account_balances view: the balance the bank showed on opening_on,
 * plus every movement since, in the account's currency. Negative on a credit
 * card means it owes.
 */
export type AccountBalance = { account_id: string; balance: string; opening_balance: string; opening_on: string }

/** Port for the Accounts section. Currency is fixed at creation: transactions depend on it. */
export type AccountsRepo = {
  load(): Promise<{ bookId: string; accounts: Account[] }>
  add(bookId: string, input: Omit<Account, 'id' | 'archived_at'>): Promise<void>
  update(id: string, patch: { name?: string; archived_at?: string | null }): Promise<void>
  balances(): Promise<AccountBalance[]>
  setOpening(id: string, opening: { opening_balance: string; opening_on: string }): Promise<void>
}

export function createAccountsRepo(db: SupabaseClient): AccountsRepo {
  return {
    async load() {
      const book = await personalBook(db)
      const accounts = check<Account[]>(
        await db.from('accounts').select('id, name, currency, kind, archived_at').eq('book_id', book.id).order('created_at'),
      )
      return { bookId: book.id, accounts }
    },
    async add(bookId, input) {
      check(await db.from('accounts').insert({ book_id: bookId, ...input }))
    },
    async update(id, patch) {
      check(await db.from('accounts').update(patch).eq('id', id))
    },
    async balances() {
      const book = await personalBook(db)
      // ::text keeps numeric exact; PostgREST would otherwise send floats.
      return check<AccountBalance[]>(
        await db.from('account_balances').select('account_id, balance::text, opening_balance::text, opening_on').eq('book_id', book.id),
      )
    },
    async setOpening(id, opening) {
      const rows = check<{ id: string }[]>(await db.from('accounts').update(opening).eq('id', id).select('id'))
      if (rows.length === 0) throw new Error('That account no longer exists.')
    },
  }
}
