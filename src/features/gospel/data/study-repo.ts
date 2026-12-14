import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'
import { monthBounds } from '@/lib/month'
import { timezoneToAdopt } from '../domain/timezone'

/** One study session. The reference is checked against the canon by the database. */
export type StudyEntry = {
  id: string
  studied_on: string
  book_code: string
  chapter: number
  verses: string | null
  minutes: number | null
  notes: string | null
}
export type NewStudyEntry = Omit<StudyEntry, 'id'>
export type Streak = { today: string; current_streak: number; longest_streak: number }
export type StudyMonth = { entries: StudyEntry[]; streak: Streak }
export type StudyRepo = {
  loadMonth(month: string, deviceTimezone: string | undefined): Promise<StudyMonth>
  add(entry: NewStudyEntry): Promise<void>
  remove(id: string): Promise<void>
}


const columns = 'id, studied_on, book_code, chapter, verses, minutes, notes'

export function createStudyRepo(db: SupabaseClient): StudyRepo {
  return {
    async loadMonth(month, deviceTimezone) {
      // The streak's "today" is computed in profiles.timezone, so settle it first.
      const profile = check<{ owner_id: string; timezone: string }>(await db.from('profiles').select('owner_id, timezone').single())
      const adopt = timezoneToAdopt(profile.timezone, deviceTimezone)
      if (adopt) check(await db.from('profiles').update({ timezone: adopt }).eq('owner_id', profile.owner_id))

      const { from, to } = monthBounds(month)
      const [entries, streak] = await Promise.all([
        db.from('study_entries').select(columns).gte('studied_on', from).lt('studied_on', to)
          .order('studied_on', { ascending: false }).order('created_at', { ascending: false }),
        db.from('study_streak').select('today, current_streak, longest_streak').single(),
      ])
      return { entries: check<StudyEntry[]>(entries), streak: check<Streak>(streak) }
    },
    async add(entry) {
      check(await db.from('study_entries').insert(entry))
    },
    async remove(id) {
      check(await db.from('study_entries').delete().eq('id', id))
    },
  }
}