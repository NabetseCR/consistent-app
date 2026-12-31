import type { SupabaseClient } from '@supabase/supabase-js'
import { parseReply, type Review } from '../insights/review'
import { check, personalBook } from './db'

export type SavedReview = { created_at: string; review: Review }

/** Port for the smart analysis the owner pastes back. */
export type ReviewsRepo = {
  latest(): Promise<SavedReview | null>
  save(review: Review): Promise<void>
}

export function createReviewsRepo(db: SupabaseClient): ReviewsRepo {
  return {
    async latest() {
      const book = await personalBook(db)
      const row = check<{ created_at: string; content: unknown } | null>(
        await db.from('finance_reviews').select('created_at, content').eq('book_id', book.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      )
      // The same check as when it was pasted: the shape may have changed since.
      if (!row) return null
      const parsed = parseReply(JSON.stringify(row.content))
      return parsed.ok ? { created_at: row.created_at, review: parsed.review } : null
    },
    async save(review) {
      const book = await personalBook(db)
      check(await db.from('finance_reviews').insert({ book_id: book.id, content: review }))
    },
  }
}
