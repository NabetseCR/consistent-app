import type { SupabaseClient } from '@supabase/supabase-js'
import type { Account } from './accounts-repo'
import { check, personalBook } from './db'
import type { NewTransaction, TxKind } from './transactions-repo'

/** A bank transaction already logged, waiting only for a category (view bank_to_sort). */
export type ToSort = {
  id: string
  kind: TxKind
  amount: string
  currency: string
  occurred_on: string
  merchant: string | null
  subject: string | null
  /** Its Unsorted category, so the picker can leave it out. */
  category_id: string
}
/** A bank email the app would not log by itself (view bank_inbox). Null: the email did not say. */
export type BankMail = {
  id: string
  received_at: string
  sender: string
  subject: string | null
  status: 'read' | 'unreadable'
  kind: 'expense' | 'income' | 'refund' | null
  amount: string | null
  currency: string | null
  merchant: string | null
  occurred_on: string | null
  account_id: string | null
  category_id: string | null
  /** A transaction already logged that looks like this one. */
  match_id: string | null
  /** Gmail's link to confirm the forwarding rule. */
  action_url: string | null
}
/** Four digits of a card or account, or 'sinpe': where received SINPE Móvil arrives. */
export type BankCode = { account_id: string; last4: string }

/** Port for what bank emails leave to the owner. The bank-email function does the rest. */
export type BankRepo = {
  load(): Promise<{ toSort: ToSort[]; waiting: BankMail[] }>
  /** Sorts it and the other unsorted ones from the same store; returns how many. */
  sort(transactionId: string, categoryId: string): Promise<number>
  log(bookId: string, emailId: string, tx: NewTransaction): Promise<void>
  link(emailId: string, transactionId: string): Promise<void>
  dismiss(emailId: string): Promise<void>
  cards(): Promise<BankCode[]>
  /** Replaces the account's codes. */
  setCards(bookId: string, account: Account, codes: string[]): Promise<void>
}

const mailColumns =
  'id, received_at, sender, subject, status, kind, amount::text, currency, merchant, occurred_on, account_id, category_id, match_id, action_url'

export function createBankRepo(db: SupabaseClient): BankRepo {
  return {
    async load() {
      const book = await personalBook(db)
      const [toSort, waiting] = await Promise.all([
        db.from('bank_to_sort').select('id, kind, amount::text, currency, occurred_on, merchant, subject, category_id')
          .eq('book_id', book.id).order('occurred_on', { ascending: false }),
        db.from('bank_inbox').select(mailColumns).eq('book_id', book.id).order('received_at', { ascending: false }),
      ])
      return { toSort: check<ToSort[]>(toSort), waiting: check<BankMail[]>(waiting) }
    },
    async sort(transactionId, categoryId) {
      return check<number>(await db.rpc('sort_bank_transaction', { p_transaction: transactionId, p_category: categoryId }))
    },
    async log(bookId, emailId, tx) {
      check(await db.from('transactions').insert({ book_id: bookId, ...tx, bank_email_id: emailId }), 'Already logged.')
    },
    async link(emailId, transactionId) {
      check(await db.from('transactions').update({ bank_email_id: emailId }).eq('id', transactionId), 'Already linked.')
    },
    async dismiss(emailId) {
      check(await db.from('bank_emails').update({ dismissed_at: new Date().toISOString() }).eq('id', emailId))
    },
    async cards() {
      const book = await personalBook(db)
      return check<BankCode[]>(await db.from('account_cards').select('account_id, last4').eq('book_id', book.id).order('last4'))
    },
    async setCards(bookId, account, codes) {
      const current = check<BankCode[]>(await db.from('account_cards').select('account_id, last4').eq('account_id', account.id))
      const added = codes.filter((c) => !current.some((x) => x.last4 === c))
      const removed = current.map((x) => x.last4).filter((c) => !codes.includes(c))
      // Add first: if another account has those digits, nothing has been lost.
      if (added.length > 0) {
        check(
          await db.from('account_cards').insert(added.map((last4) => ({ book_id: bookId, account_id: account.id, currency: account.currency, last4 }))),
          `Another ${account.currency} account already uses that.`,
        )
      }
      if (removed.length > 0) check(await db.from('account_cards').delete().eq('account_id', account.id).in('last4', removed))
    },
  }
}
