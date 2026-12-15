import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from '@/lib/check'

export type PackingItem = { id: string; name: string; packed: boolean }
export type PackingTemplate = { id: string; name: string }

/** Port for a trip's packing list and the book's reusable templates. */
export type PackingRepo = {
  load(tripId: string): Promise<{ items: PackingItem[]; templates: PackingTemplate[] }>
  addItem(bookId: string, tripId: string, name: string): Promise<void>
  setPacked(itemId: string, packed: boolean): Promise<void>
  removeItem(itemId: string): Promise<void>
  /** Copies the template's items the trip doesn't have yet; returns how many were added. */
  copyTemplate(tripId: string, templateId: string): Promise<number>
  saveAsTemplate(bookId: string, name: string, itemNames: string[]): Promise<void>
}

const duplicateItem = 'Already on the packing list.'

export function createPackingRepo(db: SupabaseClient): PackingRepo {
  return {
    async load(tripId) {
      const items = check<PackingItem[]>(
        await db.from('trip_packing_items').select('id, name, packed').eq('trip_id', tripId).order('position').order('created_at'),
      )
      // RLS limits templates to books the caller can access: here, the personal book.
      const templates = check<PackingTemplate[]>(await db.from('packing_templates').select('id, name').order('name'))
      return { items, templates }
    },
    async addItem(bookId, tripId, name) {
      // Appended after copied items, which take positions 1..n.
      check(await db.from('trip_packing_items').insert({ book_id: bookId, trip_id: tripId, name, position: 10_000 }), duplicateItem)
    },
    async setPacked(itemId, packed) {
      check(await db.from('trip_packing_items').update({ packed }).eq('id', itemId))
    },
    async removeItem(itemId) {
      check(await db.from('trip_packing_items').delete().eq('id', itemId))
    },
    async copyTemplate(tripId, templateId) {
      return check<number>(await db.rpc('copy_packing_template', { p_trip: tripId, p_template: templateId }))
    },
    async saveAsTemplate(bookId, name, itemNames) {
      const template = check<{ id: string }>(
        await db.from('packing_templates').insert({ book_id: bookId, name }).select('id').single(),
        'You already have a template with that name.',
      )
      const rows = itemNames.map((item, position) => ({ book_id: bookId, template_id: template.id, name: item, position }))
      const saved = await db.from('packing_template_items').insert(rows)
      if (saved.error) {
        // Don't leave an empty template behind.
        await db.from('packing_templates').delete().eq('id', template.id)
        check(saved)
      }
    },
  }
}
