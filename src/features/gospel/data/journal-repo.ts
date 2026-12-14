import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

/** A journal entry; `search` (a generated tsvector) stays in the database. */
export type JournalEntry = { id: string; written_on: string; body: string; tags: string[] }
export type NewJournalEntry = Omit<JournalEntry, 'id'>
export type JournalFilter = { text: string; tag: string | null }
export type JournalRepo = {
  search(filter: JournalFilter): Promise<JournalEntry[]>
  tags(): Promise<string[]>
  add(entry: NewJournalEntry): Promise<void>
  remove(id: string): Promise<void>
}

export function createJournalRepo(db: SupabaseClient): JournalRepo {
  return {
    async search({ text, tag }) {
      let query = db.from('journal_entries').select('id, written_on, body, tags')
      // websearch syntax is forgiving ("faith -fear", quoted phrases) and never throws on user input.
      if (text) query = query.textSearch('search', text, { type: 'websearch', config: 'english' })
      if (tag) query = query.contains('tags', [tag])
      return check<JournalEntry[]>(
        await query.order('written_on', { ascending: false }).order('created_at', { ascending: false }).limit(200),
      )
    },
    async tags() {
      const rows = check<{ tags: string[] }[]>(await db.from('journal_entries').select('tags'))
      return [...new Set(rows.flatMap((r) => r.tags))].sort()
    },
    async add(entry) {
      check(await db.from('journal_entries').insert(entry))
    },
    async remove(id) {
      check(await db.from('journal_entries').delete().eq('id', id))
    },
  }
}
