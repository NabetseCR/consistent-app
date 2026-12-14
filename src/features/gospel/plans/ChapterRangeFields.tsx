import type { ChapterRange } from '../data/plans-repo'
import { bibleBooks, bookByCode } from '../domain/bible'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const chapterOptions = (n: number) => Array.from({ length: n }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)

/** Book plus first and last chapter; a new book starts again at chapter 1. */
export function ChapterRangeFields({ value, onChange }: { value: ChapterRange; onChange: (r: ChapterRange) => void }) {
  const chapters = bookByCode(value.book_code)?.chapters ?? 1
  return (
    <>
      <select aria-label="Book" className={selectClass} value={value.book_code}
        onChange={(e) => onChange({ book_code: e.target.value, from: 1, to: 1 })}>
        {bibleBooks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
      </select>
      <select aria-label="From chapter" className={selectClass} value={value.from}
        onChange={(e) => onChange({ ...value, from: Number(e.target.value) })}>
        {chapterOptions(chapters)}
      </select>
      <span className="text-muted-foreground text-sm">to</span>
      <select aria-label="To chapter" className={selectClass} value={value.to}
        onChange={(e) => onChange({ ...value, to: Number(e.target.value) })}>
        {chapterOptions(chapters)}
      </select>
    </>
  )
}

export const rangeError = (r: ChapterRange) => (r.to < r.from ? 'The last chapter must not come before the first.' : null)
