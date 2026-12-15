import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { HabitToday } from '../data/habits-repo'

type Props = {
  habit: HabitToday
  onCount: (count: number) => Promise<void>
  /** Leave out to hide archiving (the home dashboard only checks habits off). */
  onArchive?: () => Promise<void>
}

export function HabitRow({ habit: h, onCount, onArchive }: Props) {
  const [confirming, setConfirming] = useState(false)
  // Optimistic: a tap shows at once, and quick taps build on the shown count,
  // not on a server value that has not caught up yet.
  const [shown, setShown] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(0)
  const count = shown ?? h.count

  function set(next: number) {
    setShown(next)
    setError(null)
    pending.current++
    onCount(next)
      .then(() => {
        if (--pending.current === 0) setShown(null) // the refetched value has landed
      })
      .catch((err: unknown) => {
        pending.current--
        setShown(null)
        setError((err as Error).message)
      })
  }
  return (
    <li aria-label={h.name} className="flex flex-wrap items-center gap-2 py-2 text-sm">
      {h.kind === 'check' ? (
        <label className="flex items-center gap-2">
          <input type="checkbox" aria-label={`${h.name} done today`} className="size-5"
            checked={count >= 1} onChange={(e) => set(e.target.checked ? 1 : 0)} />
          <span className="font-medium">{h.name}</span>
        </label>
      ) : (
        <span className="font-medium">{h.name}</span>
      )}
      {count >= h.goal && <span className="rounded-full bg-[var(--viz-fill)] px-2 text-xs font-medium text-white">Complete</span>}
      {onArchive && (
        <span className="ml-auto flex gap-1">
          {confirming ? (
            <>
              <Button size="sm" variant="destructive" onClick={() => void onArchive()}>Confirm archive</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" aria-label={`Archive ${h.name}`} onClick={() => setConfirming(true)}>Archive</Button>
          )}
        </span>
      )}
      {h.kind === 'count' && (
        <span className="flex w-full items-center gap-1">
          <Button size="sm" variant="outline" aria-label={`Remove one from ${h.name}`} disabled={count === 0}
            onClick={() => set(count - 1)}>−</Button>
          <span className="min-w-12 text-center tabular-nums">{count} / {h.goal}</span>
          <Button size="sm" variant="outline" aria-label={`Add one to ${h.name}`} onClick={() => set(count + 1)}>+</Button>
        </span>
      )}
      {error && <p role="alert" className="text-destructive w-full text-xs">{error}</p>}
    </li>
  )
}
