import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { StudyEntry } from '../data/study-repo'
import { formatRef } from '../domain/bible'

export function StudyList({ entries, emptyText, onDelete }: { entries: StudyEntry[]; emptyText: string; onDelete: (id: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState<string | null>(null)
  if (entries.length === 0) return <p className="text-muted-foreground text-sm">{emptyText}</p>
  return (
    <ul aria-label="Study entries" className="flex flex-col divide-y">
      {entries.map((e) => {
        const ref = formatRef(e)
        return (
          <li key={e.id} className="flex flex-col gap-0.5 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-x-3">
              <span className="font-medium">{ref}</span>
              <span className="text-muted-foreground">{e.studied_on}</span>
              {e.minutes !== null && <span className="text-muted-foreground">{e.minutes} min</span>}
              <span className="ml-auto flex gap-1">
                {confirming === e.id ? (
                  <>
                    <Button size="sm" variant="destructive" onClick={() => void onDelete(e.id)}>Confirm delete</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" aria-label={`Delete ${ref}`} onClick={() => setConfirming(e.id)}>Delete</Button>
                )}
              </span>
            </div>
            {e.notes && <p className="text-muted-foreground whitespace-pre-line">{e.notes}</p>}
          </li>
        )
      })}
    </ul>
  )
}
