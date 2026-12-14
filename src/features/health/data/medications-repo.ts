import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

/** Doses are rows the database expands from each schedule (see ensure_medication_doses). */
export type DoseStatus = 'pending' | 'taken' | 'skipped'
export type Dose = { id: string; medication_id: string; name: string; dose: string; due_at: string; status: DoseStatus }
export type Medication = {
  id: string; name: string; dose: string; times: string[]; days: number[] | null; starts_on: string; ends_on: string | null
}
export type NewMedication = Omit<Medication, 'id'>
export type MedicationsRepo = {
  load(): Promise<{ timezone: string; doses: Dose[]; medications: Medication[] }>
  mark(doseId: string, status: DoseStatus): Promise<void>
  add(medication: NewMedication): Promise<void>
  archive(id: string): Promise<void>
}

const hhmm = (t: string) => t.slice(0, 5) // Postgres sends time as 08:00:00

export function createMedicationsRepo(db: SupabaseClient): MedicationsRepo {
  return {
    async load() {
      // Keep the 14-day dose window moving forward each time Care opens.
      check(await db.rpc('ensure_medication_doses'))
      const [profile, doses, meds] = await Promise.all([
        db.from('profiles').select('timezone').single(),
        db.from('doses_today').select('id, medication_id, name, dose, due_at, status').order('due_at'),
        db.from('medications').select('id, name, dose, times, days, starts_on, ends_on').is('archived_at', null).order('name'),
      ])
      return {
        timezone: check<{ timezone: string }>(profile).timezone,
        doses: check<Dose[]>(doses),
        medications: check<Medication[]>(meds).map((m) => ({ ...m, times: m.times.map(hhmm) })),
      }
    },
    async mark(doseId, status) {
      check(await db.from('medication_doses')
        .update({ status, marked_at: status === 'pending' ? null : new Date().toISOString() }).eq('id', doseId))
    },
    async add(medication) {
      check(await db.from('medications').insert(medication))
    },
    async archive(id) {
      check(await db.from('medications').update({ archived_at: new Date().toISOString() }).eq('id', id))
    },
  }
}
