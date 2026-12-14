import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

/** One session; minutes per week are summed by the exercise_weeks view. */
export type Intensity = 'light' | 'moderate' | 'vigorous'
export type ExerciseEntry = { id: string; done_on: string; kind: string; minutes: number; intensity: Intensity | null; notes: string | null }
export type NewExerciseEntry = Omit<ExerciseEntry, 'id'>
export type ExerciseWeek = { week_start: string; minutes: number }
export type ExerciseRepo = {
  load(from: string): Promise<{ entries: ExerciseEntry[]; weeks: ExerciseWeek[] }>
  add(entry: NewExerciseEntry): Promise<void>
  remove(id: string): Promise<void>
}

export function createExerciseRepo(db: SupabaseClient): ExerciseRepo {
  return {
    async load(from) {
      const [entries, weeks] = await Promise.all([
        db.from('exercise_entries').select('id, done_on, kind, minutes, intensity, notes').gte('done_on', from)
          .order('done_on', { ascending: false }).order('created_at', { ascending: false }),
        db.from('exercise_weeks').select('week_start, minutes').gte('week_start', from),
      ])
      return { entries: check<ExerciseEntry[]>(entries), weeks: check<ExerciseWeek[]>(weeks) }
    },
    async add(entry) {
      check(await db.from('exercise_entries').insert(entry))
    },
    async remove(id) {
      check(await db.from('exercise_entries').delete().eq('id', id))
    },
  }
}
