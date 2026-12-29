import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'
import { adoptDeviceTimezone } from '@/lib/timezone'

export type Sex = 'female' | 'male'
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active'
export type BmiCategory = 'underweight' | 'normal' | 'overweight' | 'obesity'
export type BodyProfile = { sex: Sex; birth_on: string; height_cm: number; activity: Activity }

/** From the body_status view: the latest weight, its 7-day average, age and BMI. Null until there is data for it. */
export type BodyStatus = {
  profile: BodyProfile | null
  age: number | null
  measured_on: string | null
  weight_kg: number | null
  week_avg: number | null
  bmi: number | null
  bmi_category: BmiCategory | null
}
/** One day of the body_trend view; week_avg is the average of the 7 days ending on it. */
export type Measurement = {
  id: string; measured_on: string; weight_kg: number; waist_cm: number | null; body_fat_pct: number | null; week_avg: number
}
/** Left-out optional values keep what the day already has. */
export type NewMeasurement = { measured_on: string; weight_kg: number; waist_cm?: number; body_fat_pct?: number }

export type BodyRepo = {
  /** Status plus the measurements since `from`, oldest first. */
  load(from: string): Promise<{ status: BodyStatus; measurements: Measurement[] }>
  saveProfile(profile: BodyProfile): Promise<void>
  log(measurement: NewMeasurement): Promise<void>
  remove(id: string): Promise<void>
}

export function createBodyRepo(db: SupabaseClient, deviceTimezone?: string): BodyRepo {
  return {
    async load(from) {
      await adoptDeviceTimezone(db, deviceTimezone)
      const [status, measurements] = await Promise.all([
        db.from('body_status').select('sex, birth_on, height_cm, activity, age, measured_on, weight_kg, week_avg, bmi, bmi_category').single(),
        db.from('body_trend').select('id, measured_on, weight_kg, waist_cm, body_fat_pct, week_avg').gte('measured_on', from).order('measured_on'),
      ])
      type Row = Omit<BodyStatus, 'profile'> & { [K in keyof BodyProfile]: BodyProfile[K] | null }
      const { sex, birth_on, height_cm, activity, ...rest } = check<Row>(status)
      const profile = sex && birth_on && height_cm !== null && activity ? { sex, birth_on, height_cm, activity } : null
      return { status: { ...rest, profile }, measurements: check<Measurement[]>(measurements) }
    },
    async saveProfile(profile) {
      check(await db.from('body_profiles').upsert(profile, { onConflict: 'owner_id' }))
    },
    async log(measurement) {
      // One row per day: logging the same day again corrects it.
      check(await db.from('body_measurements').upsert(measurement, { onConflict: 'owner_id,measured_on' }))
    },
    async remove(id) {
      check(await db.from('body_measurements').delete().eq('id', id))
    },
  }
}
