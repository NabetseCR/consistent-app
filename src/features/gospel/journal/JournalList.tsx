import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { JournalEntry } from '../data/journal-repo'

type Props = { entries: JournalEntry[]; onTag: (tag: string) => void; onDelete: (id: string) => Promise<void> }

export function JournalList({ entries, onTag, onDelete }: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)
  return (
    <ul aria-label="Journal entries" className="flex flex-col divide-y">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-col gap-1 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-muted-foreground tabular-nums">{e.written_on}</span>
            {e.tags.map((t) => (
              <button key={t} type="button" onClick={() => onTag(t)} className="text-muted-foreground bg-accent rounded-full px-2 text-xs">
                #{t}
              </button>
            ))}
            <span className="ml-auto flex gap-1">
              {confirming === e.id ? (
                <>
                  <Button size="sm" variant="destructive" onClick={() => void onDelete(e.id)}>Confirm delete</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" aria-label={`Delete entry from ${e.written_on}`} onClick={() => setConfirming(e.id)}>
                  Delete
                </Button>
              )}
            </span>
          </div>
          <p className="whitespace-pre-line">{e.body}</p>
        </li>
      ))}
    </ul>
  )
}
