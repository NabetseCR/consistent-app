import type { SupabaseClient } from '@supabase/supabase-js'
import { check, personalBook } from './db'

/** rate_to_base: 1 unit of `currency` in the book's base currency, as an exact decimal string. */
export type FxRate = { id: string; currency: string; rate_to_base: string; valid_from: string }

/** Port for the Exchange rates section. Rates only prefill transactions; history never changes. */
export type RatesRepo = {
  load(): Promise<{ bookId: string; baseCurrency: string; rates: FxRate[] }>
  add(bookId: string, input: Omit<FxRate, 'id'>): Promise<void>
}

export function createRatesRepo(db: SupabaseClient): RatesRepo {
  return {
    async load() {
      const book = await personalBook(db)
      // ::text keeps numeric(18,6) exact; a JSON number would be parsed as a float.
      const rates = check<FxRate[]>(
        await db
          .from('fx_rates')
          .select('id, currency, rate_to_base::text, valid_from')
          .eq('book_id', book.id)
          .order('valid_from', { ascending: false }),
      )
      return { bookId: book.id, baseCurrency: book.base_currency, rates }
    },
    async add(bookId, input) {
      check(await db.from('fx_rates').insert({ book_id: bookId, ...input }), 'There is already a rate for that currency and date.')
    },
  }
}
