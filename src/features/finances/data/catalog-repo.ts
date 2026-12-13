import type { SupabaseClient } from '@supabase/supabase-js'
import type { BucketKind, CategoryKind, StarterPlan } from '../domain/starter-plan'

export type Bucket = { id: string; name: string; kind: BucketKind; target_pct: number; sort_order: number }
export type Category = {
  id: string
  bucket_id: string
  name: string
  kind: CategoryKind
  archived_at: string | null
  sort_order: number
}
export type Catalog = { bookId: string; buckets: Bucket[]; categories: Category[] }

/** Port for the Setup screen. The Supabase adapter is below; tests use a fake. */
export type CatalogRepo = {
  load(): Promise<Catalog>
  applyStarterPlan(bookId: string, plan: StarterPlan): Promise<void>
  addCategory(bookId: string, input: { bucketId: string; name: string; kind: CategoryKind }): Promise<void>
  updateCategory(id: string, patch: { name?: string; archived_at?: string | null }): Promise<void>
  updateBucket(id: string, patch: { name?: string; target_pct?: number }): Promise<void>
}

/** Turns Postgres errors into messages the owner can act on. */
function check<T>({ data, error }: { data: T | null; error: { code?: string; message: string } | null }): T {
  if (!error) return data as T
  if (error.code === '23505') throw new Error('That name is already used. Pick another one.')
  throw new Error('Could not save. Try again.')
}

export function createCatalogRepo(db: SupabaseClient): CatalogRepo {
  return {
    async load() {
      const book = check<{ id: string }>(await db.from('books').select('id').eq('kind', 'personal').single())
      const [buckets, categories] = await Promise.all([
        db.from('buckets').select('id, name, kind, target_pct, sort_order').eq('book_id', book.id).order('sort_order'),
        db
          .from('categories')
          .select('id, bucket_id, name, kind, archived_at, sort_order')
          .eq('book_id', book.id)
          .order('sort_order'),
      ])
      return { bookId: book.id, buckets: check<Bucket[]>(buckets), categories: check<Category[]>(categories) }
    },

    async applyStarterPlan(bookId, plan) {
      const created = check(
        await db
          .from('buckets')
          .insert(plan.buckets.map((b) => ({ book_id: bookId, name: b.name, kind: b.kind, target_pct: b.targetPct, sort_order: b.sortOrder })))
          .select('id, name'),
      ) as { id: string; name: string }[]
      const idByName = new Map(created.map((b) => [b.name, b.id]))
      const rows = plan.buckets.flatMap((b) =>
        b.categories.map((c) => ({ book_id: bookId, bucket_id: idByName.get(b.name), name: c.name, kind: c.kind, sort_order: c.sortOrder })),
      )
      const { error } = await db.from('categories').insert(rows)
      if (error) {
        // No transaction over REST: undo the buckets so the template can be applied again.
        await db.from('buckets').delete().in('id', [...idByName.values()])
        check({ data: null, error })
      }
    },

    async addCategory(bookId, { bucketId, name, kind }) {
      check(await db.from('categories').insert({ book_id: bookId, bucket_id: bucketId, name, kind, sort_order: 999 }))
    },

    async updateCategory(id, patch) {
      check(await db.from('categories').update(patch).eq('id', id))
    },

    async updateBucket(id, patch) {
      check(await db.from('buckets').update(patch).eq('id', id))
    },
  }
}
