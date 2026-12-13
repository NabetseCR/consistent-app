import type { SupabaseClient } from '@supabase/supabase-js'
import type { AccountKind, Currency } from '../domain/currencies'
import { check, personalBook } from './db'

export type Account = { id: string; name: string; currency: Currency; kind: AccountKind; archived_at: string | null }

/** Port for the Accounts section. Currency is fixed at creation: transactions depend on it. */
export type AccountsRepo = {
  load(): Promise<{ bookId: string; accounts: Account[] }>
  add(bookId: string, input: Omit<Account, 'id' | 'archived_at'>): Promise<void>
  update(id: string, patch: { name?: string; archived_at?: string | null }): Promise<void>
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
  }
}
