import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Measurement } from '../data/body-repo'
import { formatDay } from '../domain/body'

const FIRST = 10

/** Newest first; the chart's numbers in text form, and where a wrong entry is deleted. */
export function MeasurementList({ points, onRemove }: { points: Measurement[]; onRemove: (id: string) => Promise<void> }) {
  const [all, setAll] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const newest = points.toReversed()

  return (
    <div className="flex flex-col items-start gap-2">
      <ul aria-label="Measurements" className="flex w-full flex-col divide-y">
        {(all ? newest : newest.slice(0, FIRST)).map((m) => {
          const extras = [m.waist_cm !== null && `waist ${m.waist_cm} cm`, m.body_fat_pct !== null && `body fat ${m.body_fat_pct}%`].filter(Boolean)
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 py-2 text-sm">
              <span className="text-muted-foreground">{formatDay(m.measured_on)}</span>
              <span className="font-medium tabular-nums">{m.weight_kg} kg</span>
              {extras.length > 0 && <span className="text-muted-foreground">{extras.join(' · ')}</span>}
              <span className="ml-auto flex gap-1">
                {confirming === m.id ? (
                  <>
                    <Button size="sm" variant="destructive" onClick={() => void onRemove(m.id)}>Confirm delete</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" aria-label={`Delete ${formatDay(m.measured_on)}`} onClick={() => setConfirming(m.id)}>Delete</Button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {!all && points.length > FIRST && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>Show all {points.length}</Button>}
    </div>
  )
}
