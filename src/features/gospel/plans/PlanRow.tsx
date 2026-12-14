import { useState, type FormEvent } from 'react'
import { Meter } from '@/components/Meter'
import { Button } from '@/components/ui/button'
import type { ChapterRange, Plan } from '../data/plans-repo'
import { formatRef } from '../domain/bible'
import { ChapterRangeFields, rangeError } from './ChapterRangeFields'

type Props = {
  plan: Plan
  onSetDone: (itemId: string, done: boolean) => Promise<void>
  onAddReadings: (range: ChapterRange, startPosition: number) => Promise<void>
  onArchive: () => Promise<void>
}

const refOf = (i: { book_code: string; chapter: number }) => formatRef({ ...i, verses: null })

export function PlanRow({ plan: p, onSetDone, onAddReadings, onArchive }: Props) {
  const [mode, setMode] = useState<'idle' | 'add' | 'archive'>('idle')
  const [range, setRange] = useState<ChapterRange>({ book_code: 'GEN', from: 1, to: 1 })
  const [error, setError] = useState<string | null>(null)
  const pct = new Intl.NumberFormat(navigator.language, { maximumFractionDigits: 2 }).format(p.pct as Intl.StringNumericLiteral)
  const progress = `${p.done} of ${p.total} · ${pct}%`
  const next = p.items.find((i) => i.position === p.next_position)

  async function add(e: FormEvent) {
    e.preventDefault()
    const bad = rangeError(range)
    if (bad) return setError(bad)
    try {
      await onAddReadings(range, Math.max(0, ...p.items.map((i) => i.position)) + 1)
      setMode('idle')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <li aria-label={p.name} className="flex flex-col gap-1.5 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{p.name}</span>
        <span className="text-muted-foreground ml-auto tabular-nums">{progress}</span>
      </div>
      <Meter label={p.name} fill={p.total ? p.done / p.total : 0} valueText={progress} />
      {next ? (
        <div className="flex items-center gap-2">
          <span>Next: {refOf(next)}</span>
          <Button size="sm" variant="outline" aria-label={`Mark ${refOf(next)} done`} onClick={() => void onSetDone(next.id, true)}>
            Done
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">Plan complete</p>
      )}
      <details>
        <summary className="text-muted-foreground cursor-pointer text-xs">Readings ({p.total})</summary>
        <ul className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
          {p.items.map((i) => (
            <li key={i.id}>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={i.done} onChange={(e) => void onSetDone(i.id, e.target.checked)} />
                {refOf(i)}
              </label>
            </li>
          ))}
        </ul>
      </details>
      {mode === 'add' ? (
        <form aria-label={`Add readings to ${p.name}`} onSubmit={(e) => void add(e)} className="flex flex-wrap items-center gap-2">
          <ChapterRangeFields value={range} onChange={setRange} />
          <Button type="submit" size="sm">Add</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode('idle')}>Cancel</Button>
        </form>
      ) : mode === 'archive' ? (
        <div className="flex gap-2">
          <Button size="sm" variant="destructive" onClick={() => void onArchive()}>Confirm archive</Button>
          <Button size="sm" variant="ghost" onClick={() => setMode('idle')}>Cancel</Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setMode('add')}>Add readings</Button>
          <Button size="sm" variant="ghost" onClick={() => setMode('archive')}>Archive</Button>
        </div>
      )}
      {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
    </li>
  )
}
