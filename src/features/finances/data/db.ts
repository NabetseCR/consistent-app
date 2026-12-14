import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

export { check }

/** The signed-in user's personal book (one per user, created at sign-up). */
export async function personalBook(db: SupabaseClient) {
  return check<{ id: string; base_currency: string }>(
    await db.from('books').select('id, base_currency').eq('kind', 'personal').single(),
  )
}
