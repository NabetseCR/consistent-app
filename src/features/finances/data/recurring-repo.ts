import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/month'
import type { Freq } from '../domain/recurrence'
import type { NewTransaction, TxKind } from './transactions-repo'
import type { NewTransfer } from './transfers-repo'
import { check, personalBook } from './db'

/**
 * Something that repeats: salary, rent, a subscription, a loan payment, money
 * moved to savings. Like transactions, a debt payment is an expense linked to
 * the debt and saving is an expense linked to the goal, so both count in the
 * budget. The amount is the expected one, in the account's currency; it can
 * change when confirmed. A transfer has no category and goes to
 * `to_account_id`; what arrives is asked when it is recorded.
 */
export type RecurringKind = TxKind | 'transfer'
export type RecurringItem = {
  id: string
  name: string
  kind: RecurringKind
  amount: string
  currency: string
  account_id: string
  to_account_id: string | null
  category_id: string | null
  debt_id: string | null
  goal_id: string | null
  freq: Freq
  every: number
  starts_on: string
  ends_on: string | null
  paused: boolean
}
export type NewRecurringItem = Omit<RecurringItem, 'id' | 'paused'>
/** One date of an item that is neither recorded nor skipped yet. */
export type DueDate = { item: RecurringItem; due_on: string }
/** What recording a date inserts: a transaction, or a transfer for a transfer item. */
export type Recorded = NewTransaction | (NewTransfer & { kind: 'transfer' })

/** How far back an unrecorded date still shows as overdue. */
export const OVERDUE_DAYS = 365

/** Port for the Recurring screen. */
export type RecurringRepo = {
  load(): Promise<{ bookId: string; items: RecurringItem[] }>
  add(bookId: string, item: NewRecurringItem): Promise<void>
  /** Replaces every editable field. The book never changes. */
  update(id: string, item: NewRecurringItem): Promise<void>
  setPaused(id: string, paused: boolean): Promise<void>
  /** Its transactions stay; only their link to the item goes. */
  remove(id: string): Promise<void>
  /** Dates up to today not yet recorded or skipped, oldest first. Paused items have none. */
  due(today: string): Promise<DueDate[]>
  /** Records the date as a transaction linked to the item; the database allows one per date. */
  confirm(bookId: string, itemId: string, dueOn: string, tx: Recorded): Promise<void>
  skip(bookId: string, itemId: string, dueOn: string): Promise<void>
  unskip(itemId: string, dueOn: string): Promise<void>
}

const columns =
  'id, name, kind, amount::text, currency, account_id, to_account_id, category_id, debt_id, goal_id, freq, every, starts_on, ends_on, paused'

export function createRecurringRepo(db: SupabaseClient): RecurringRepo {
  async function load() {
    const book = await personalBook(db)
    const items = check<RecurringItem[]>(
      await db.from('recurring_items').select(columns).eq('book_id', book.id).in('kind', ['income', 'expense', 'transfer']).order('name'),
    )
    return { bookId: book.id, items }
  }
  return {
    load,
    async due(today) {
      const [schedule, { items }] = await Promise.all([
        db.rpc('recurring_schedule', { p_from: addDays(today, -OVERDUE_DAYS), p_to: today }),
        load(),
      ])
      const byId = new Map(items.map((i) => [i.id, i]))
      return check<{ item_id: string; due_on: string; status: string | null }[]>(schedule).flatMap((d) => {
        const item = byId.get(d.item_id)
        return item && d.status === null ? [{ item, due_on: d.due_on }] : []
      })
    },
    async confirm(bookId, itemId, dueOn, tx) {
      check(
        await db.from('transactions').insert({ book_id: bookId, ...tx, recurring_item_id: itemId, recurring_due_on: dueOn }),
        'Already recorded.',
      )
    },
    async skip(bookId, itemId, dueOn) {
      check(await db.from('recurring_skips').insert({ book_id: bookId, item_id: itemId, due_on: dueOn }), 'Already skipped.')
    },
    async unskip(itemId, dueOn) {
      check(await db.from('recurring_skips').delete().eq('item_id', itemId).eq('due_on', dueOn))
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
