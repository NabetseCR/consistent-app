import type { SupabaseClient } from '@supabase/supabase-js'
import { check, personalBook } from './db'

/** One goal, from the goal_progress view. Money is in the goal's own currency, as exact strings. */
export type Goal = {
  goal_id: string
  name: string
  currency: string
  target_amount: string
  target_date: string
  archived_at: string | null
  saved: string
  pct: string
  remaining: string
  monthly_needed: string | null
}
export type NewGoal = { name: string; target_amount: string; target_date: string; currency: string }
export type Withdrawal = { amount: string; occurred_on: string; note: string | null }

/**
 * Port for the Goals screen. Money goes IN through expenses linked to the goal
 * (Transactions), so it also counts in the budget; it comes OUT here.
 */
export type GoalsRepo = {
  load(): Promise<{ bookId: string; goals: Goal[] }>
  add(bookId: string, goal: NewGoal): Promise<void>
  withdraw(bookId: string, goal: Goal, withdrawal: Withdrawal): Promise<void>
  archive(goalId: string): Promise<void>
}

const columns =
  'goal_id, name, currency, target_amount::text, target_date, archived_at, saved::text, pct::text, remaining::text, monthly_needed::text'

export function createGoalsRepo(db: SupabaseClient): GoalsRepo {
  return {
    async load() {
      const book = await personalBook(db)
      const goals = check<Goal[]>(
        await db.from('goal_progress').select(columns).eq('book_id', book.id).order('target_date'),
      )
      return { bookId: book.id, goals }
    },
    async add(bookId, goal) {
      check(await db.from('savings_goals').insert({ book_id: bookId, ...goal }))
    },
    // A withdrawal is in the goal's currency (enforced by a trigger). No view
    // reads amount_base for goal rows, so the default fx rate of 1 is harmless.
    async withdraw(bookId, goal, w) {
      check(
        await db.from('transactions').insert({
          book_id: bookId, kind: 'goal_withdrawal', goal_id: goal.goal_id, currency: goal.currency,
          amount: w.amount, occurred_on: w.occurred_on, note: w.note,
        }),
      )
    },
    async archive(goalId) {
      check(await db.from('savings_goals').update({ archived_at: new Date().toISOString() }).eq('id', goalId))
    },
  }
}
