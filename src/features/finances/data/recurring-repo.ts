import type { SupabaseClient } from '@supabase/supabase-js'
import type { Freq } from '../domain/recurrence'
import type { TxKind } from './transactions-repo'
import { check, personalBook } from './db'

/**
 * Something that repeats: salary, rent, a subscription, a loan payment. Like
 * transactions, a debt payment is an expense linked to the debt and saving is
 * an expense linked to the goal, so both count in the budget. The amount is
 * the expected one, in the account's currency; it can change when confirmed.
 */
export type RecurringItem = {
  id: string
  name: string
  kind: TxKind
  amount: string
  currency: string
  account_id: string
  category_id: string
  debt_id: string | null
  goal_id: string | null
  freq: Freq
  every: number
  starts_on: string
  ends_on: string | null
  paused: boolean
}
export type NewRecurringItem = Omit<RecurringItem, 'id' | 'paused'>

/** Port for the Recurring screen. */
export type RecurringRepo = {
  load(): Promise<{ bookId: string; items: RecurringItem[] }>
  add(bookId: string, item: NewRecurringItem): Promise<void>
  /** Replaces every editable field. The book never changes. */
  update(id: string, item: NewRecurringItem): Promise<void>
  setPaused(id: string, paused: boolean): Promise<void>
  /** Its transactions stay; only their link to the item goes. */
  remove(id: string): Promise<void>
}

const columns =
  'id, name, kind, amount::text, currency, account_id, category_id, debt_id, goal_id, freq, every, starts_on, ends_on, paused'

export function createRecurringRepo(db: SupabaseClient): RecurringRepo {
  return {
    async load() {
      const book = await personalBook(db)
      const items = check<RecurringItem[]>(
        await db.from('recurring_items').select(columns).eq('book_id', book.id).in('kind', ['income', 'expense']).order('name'),
      )
      return { bookId: book.id, items }
    },
    async add(bookId, item) {
      check(await db.from('recurring_items').insert({ book_id: bookId, ...item }))
    },
    async update(id, item) {
      const rows = check<{ id: string }[]>(await db.from('recurring_items').update(item).eq('id', id).select('id'))
      if (rows.length === 0) throw new Error('That recurring item no longer exists.')
    },
    async setPaused(id, paused) {
      check(await db.from('recurring_items').update({ paused }).eq('id', id))
    },
    async remove(id) {
      check(await db.from('recurring_items').delete().eq('id', id))
    },
  }
}
