import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'
import { monthBounds } from '@/lib/month'
import { adoptDeviceTimezone } from '@/lib/timezone'

/** A yes/no habit always has goal 1; a count habit has a daily goal. */
export type HabitKind = 'check' | 'count'
export type NewHabit = { name: string; kind: HabitKind; goal: number }
export type HabitToday = {
  habit_id: string; name: string; kind: HabitKind; goal: number; today: string; count: number; complete: boolean
  days_tracked: number; days_complete: number; rate: string
}
export type HabitsRepo = {
  loadToday(): Promise<HabitToday[]>
  completeDays(habitId: string, month: string): Promise<string[]>
  setCount(habitId: string, day: string, count: number): Promise<void>
  add(habit: NewHabit): Promise<void>
  archive(id: string): Promise<void>
}

export function createHabitsRepo(db: SupabaseClient, deviceTimezone?: string): HabitsRepo {
  return {
    async loadToday() {
      await adoptDeviceTimezone(db, deviceTimezone)
      const [today, stats] = await Promise.all([
        db.from('habit_today').select('habit_id, name, kind, goal, today, count, complete').order('name'),
        db.from('habit_stats').select('habit_id, days_tracked, days_complete, rate::text'),
      ])
      type Stats = { habit_id: string; days_tracked: number; days_complete: number; rate: string }
      const byHabit = new Map(check<Stats[]>(stats).map((s) => [s.habit_id, s]))
      return check<Omit<HabitToday, 'days_tracked' | 'days_complete' | 'rate'>[]>(today).map((h) => {
        const s = byHabit.get(h.habit_id)
        return { ...h, days_tracked: s?.days_tracked ?? 1, days_complete: s?.days_complete ?? 0, rate: s?.rate ?? '0' }
      })
    },
    async completeDays(habitId, month) {
      const { from, to } = monthBounds(month)
      const rows = check<{ day: string }[]>(
        await db.from('habit_days').select('day').eq('habit_id', habitId).eq('complete', true).gte('day', from).lt('day', to),
      )
      return rows.map((r) => r.day)
    },
    async setCount(habitId, day, count) {
      check(await db.from('habit_checkins').upsert({ habit_id: habitId, day, count }, { onConflict: 'owner_id,habit_id,day' }))
    },
    async add(habit) {
      check(await db.from('habits').insert(habit), 'You already have a habit with that name.')
    },
    async archive(id) {
      check(await db.from('habits').update({ archived_at: new Date().toISOString() }).eq('id', id))
    },
  }
}
