import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { NewStudyEntry } from '../data/study-repo'
import { bibleBooks, bookByCode } from '../domain/bible'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
// Same shape the database checks: 16 · 1-5 · 1-5, 9. Plain splits instead of
// one regex with nested groups.
const NUMBER = /^\d{1,3}$/
const validVerses = (text: string) =>
  text.length <= 40 &&
  text.split(/, ?/).every((part) => {
    const ends = part.split('-')
    return ends.length <= 2 && ends.every((n) => NUMBER.test(n))
  })

export function StudyForm({ today, onAdd }: { today: string; onAdd: (entry: NewStudyEntry) => Promise<void> }) {
  const [book, setBook] = useState('GEN')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const chapters = bookByCode(book)?.chapters ?? 1

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const field = (key: string) => String(data.get(key) ?? '').trim()
    const verses = field('verses')
    if (verses && !validVerses(verses)) return setError('Verses look like 16, 1-5 or 1-5, 9.')
    const minutesText = field('minutes')
    const minutes = minutesText ? Number(minutesText) : null
    if (minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) {
      return setError('Minutes must be a whole number from 1 to 1440.')
    }
    setBusy(true)
    try {
      await onAdd({
        studied_on: field('studied_on') || today, book_code: book, chapter: Number(field('chapter')),
        verses: verses || null, minutes, notes: field('notes') || null,
      })
      for (const name of ['verses', 'minutes', 'notes']) {
        const el = form.elements.namedItem(name)
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.value = ''
      }
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form aria-label="Log study" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Book" className={selectClass} value={book} onChange={(e) => setBook(e.target.value)}>
          {bibleBooks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
        <select key={book} name="chapter" aria-label="Chapter" className={selectClass} defaultValue="1">
          {Array.from({ length: chapters }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
        <Input name="verses" aria-label="Verses (optional)" placeholder="Verses" className="h-8 w-24" />
        <Input name="minutes" aria-label="Minutes (optional)" inputMode="numeric" placeholder="Min" className="h-8 w-16" />
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Date
          <Input name="studied_on" aria-label="Date" type="date" defaultValue={today} className="h-8 w-40" />
        </label>
      </div>
      <textarea
        name="notes"
        aria-label="Notes (optional)"
        placeholder="Notes or insights (optional)"
        maxLength={5000}
        rows={2}
        className="border-input rounded-md border bg-transparent px-2 py-1 text-sm"
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>Log study</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
