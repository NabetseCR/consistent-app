import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

/** remind_before: minutes before starts_at; the push sender (step 7) reads them. */
export type Category = 'medical' | 'dental' | 'other'
export type Appointment = {
  id: string; starts_at: string; provider: string; category: Category; reason: string | null; notes: string | null
  is_cleaning: boolean; remind_before: number[]
}
export type NewAppointment = Omit<Appointment, 'id'>
export type AppointmentsRepo = {
  upcoming(): Promise<{ timezone: string; appointments: Appointment[] }>
  add(appointment: NewAppointment): Promise<void>
  remove(id: string): Promise<void>
}

const columns = 'id, starts_at, provider, category, reason, notes, is_cleaning, remind_before'

export function createAppointmentsRepo(db: SupabaseClient): AppointmentsRepo {
  return {
    async upcoming() {
      const [profile, rows] = await Promise.all([
        db.from('profiles').select('timezone').single(),
        db.from('appointments').select(columns).gte('starts_at', new Date().toISOString()).order('starts_at'),
      ])
      return { timezone: check<{ timezone: string }>(profile).timezone, appointments: check<Appointment[]>(rows) }
    },
    async add(appointment) {
      check(await db.from('appointments').insert(appointment))
    },
    async remove(id) {
      check(await db.from('appointments').delete().eq('id', id))
    },
  }
}
