import type { SupabaseClient } from '@supabase/supabase-js'

type Result<T> = { data: T | null; error: { code?: string; message: string } | null }

/** Turns Postgres errors into messages the owner can act on. */
export function check<T>({ data, error }: Result<T>, duplicate = 'That name is already used. Pick another one.'): T {
  if (!error) return data as T
  if (error.code === '23505') throw new Error(duplicate)
  throw new Error('Could not save. Try again.')
}

/** The signed-in user's personal book (one per user, created at sign-up). */
export async function personalBook(db: SupabaseClient) {
  return check<{ id: string; base_currency: string }>(
    await db.from('books').select('id, base_currency').eq('kind', 'personal').single(),
  )
}
