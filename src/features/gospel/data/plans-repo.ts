import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

/** Inclusive chapters of one book, e.g. Mark 1–16. */
export type ChapterRange = { book_code: string; from: number; to: number }
export type PlanItem = { id: string; position: number; book_code: string; chapter: number; done: boolean }
/** One active plan: totals and the next reading come from the reading_plan_progress view. */
export type Plan = { id: string; name: string; total: number; done: number; pct: string; next_position: number | null; items: PlanItem[] }
export type PlansRepo = {
  load(): Promise<Plan[]>
  create(name: string, range: ChapterRange): Promise<void>
  addReadings(planId: string, range: ChapterRange, startPosition: number): Promise<void>
  setDone(itemId: string, done: boolean): Promise<void>
  archive(planId: string): Promise<void>
}

const itemsFor = (planId: string, range: ChapterRange, start: number) =>
  Array.from({ length: range.to - range.from + 1 }, (_, i) => ({
    plan_id: planId, position: start + i, book_code: range.book_code, chapter: range.from + i,
  }))

export function createPlansRepo(db: SupabaseClient): PlansRepo {
  return {
    async load() {
      const [plans, items] = await Promise.all([
        db.from('reading_plan_progress').select('id:plan_id, name, total, done, pct::text, next_position')
          .is('archived_at', null).order('name'),
        db.from('reading_plan_items').select('id, plan_id, position, book_code, chapter, done_at').order('position'),
      ])
      type Row = { id: string; plan_id: string; position: number; book_code: string; chapter: number; done_at: string | null }
      const rows = check<Row[]>(items)
      return check<Omit<Plan, 'items'>[]>(plans).map((p) => ({
        ...p,
        items: rows.filter((i) => i.plan_id === p.id).map(({ id, position, book_code, chapter, done_at }) => ({
          id, position, book_code, chapter, done: done_at !== null,
        })),
      }))
    },
    async create(name, range) {
      const plan = check<{ id: string }>(
        await db.from('reading_plans').insert({ name }).select('id').single(),
        'You already have a plan with that name.',
      )
      const { error } = await db.from('reading_plan_items').insert(itemsFor(plan.id, range, 1))
      if (error) {
        // Two requests, not one transaction: never leave an empty plan behind.
        await db.from('reading_plans').delete().eq('id', plan.id)
        check({ data: null, error })
      }
    },
    async addReadings(planId, range, startPosition) {
      check(await db.from('reading_plan_items').insert(itemsFor(planId, range, startPosition)))
    },
    async setDone(itemId, done) {
      check(await db.from('reading_plan_items').update({ done_at: done ? new Date().toISOString() : null }).eq('id', itemId))
    },
    async archive(planId) {
      check(await db.from('reading_plans').update({ archived_at: new Date().toISOString() }).eq('id', planId))
    },
  }
}
