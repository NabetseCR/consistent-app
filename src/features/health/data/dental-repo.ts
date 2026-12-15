import { loggedCleaningStartsAt } from '../domain/cleaning'
import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'
import type { Appointment } from './appointments-repo'

/** From the dental_status view: the last cleaning done and when the next is due (SPEC #14). */
export type DentalStatus = { interval_months: number; last_cleaning_on: string | null; next_cleaning_due: string | null }
export type CleaningLog = { on: string; provider: string; notes: string | null }
export type DentalRepo = {
  load(): Promise<{ timezone: string; status: DentalStatus; history: Appointment[] }>
  setInterval(months: number): Promise<void>
  logCleaning(cleaning: CleaningLog): Promise<void>
}

export function createDentalRepo(db: SupabaseClient): DentalRepo {
  return {
    async load() {
      const [profile, status, history] = await Promise.all([
        db.from('profiles').select('timezone').single(),
        db.from('dental_status').select('interval_months, last_cleaning_on, next_cleaning_due').single(),
        db.from('appointments').select('id, starts_at, provider, category, reason, notes, is_cleaning, remind_before')
          .eq('category', 'dental').order('starts_at', { ascending: false }).limit(50),
      ])
      return {
        timezone: check<{ timezone: string }>(profile).timezone,
        status: check<DentalStatus>(status),
        history: check<Appointment[]>(history),
      }
    },
    async setInterval(months) {
      check(await db.from('dental_settings').upsert({ cleaning_interval_months: months }, { onConflict: 'owner_id' }))
    },
    async logCleaning({ on, provider, notes }) {
      check(await db.from('appointments').insert({
        // A cleaning already done: the start of that local day, no reminders.
        starts_at: loggedCleaningStartsAt(on), provider, category: 'dental', is_cleaning: true, notes, remind_before: [],
      }))
    },
  }
}
