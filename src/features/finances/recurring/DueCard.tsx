import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { DueDate } from '../data/recurring-repo'
import { formatMoney } from '../domain/money'

const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const day = (iso: string) => dayFormat.format(new Date(`${iso}T00:00:00Z`))
const keyOf = (d: DueDate) => `${d.item.id}@${d.due_on}`

/** "Due today" or "Overdue since Dec 1", as Finances and Home both say it. */
export const dueLabel = (dueOn: string, today: string) => (dueOn < today ? `Overdue since ${day(dueOn)}` : 'Due today')

/**
 * Recurring dates waiting for the owner: Record opens a prefilled form
 * (`renderRecorder`), Skip marks the date skipped and offers Undo.
 */
export function DueCard({ due, today, onSkip, onUndo, renderRecorder }: {
  due: DueDate[]
  today: string
  onSkip: (d: DueDate) => Promise<void>
  onUndo: (d: DueDate) => Promise<void>
  renderRecorder: (d: DueDate, close: () => void) => ReactNode
}) {
  const [recording, setRecording] = useState<string | null>(null)
  const [skipped, setSkipped] = useState<DueDate | null>(null)
  if (due.length === 0 && !skipped) return null
  return (
    <Card role="region" aria-labelledby="due-heading">
      <CardHeader><CardTitle id="due-heading">Due</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2">
        {skipped && (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            Skipped {skipped.item.name} for {day(skipped.due_on)}.
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await onUndo(skipped)
                setSkipped(null)
              }}
            >
              Undo
            </Button>
          </p>
        )}
        {due.length > 0 && (
          <ul aria-label="Due recurring items" className="flex flex-col divide-y">
            {due.map((d) => (
              <li key={keyOf(d)} aria-label={d.item.name} className="flex flex-col gap-1 py-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="font-medium">{d.item.name}</span>
                  <span className="tabular-nums">{formatMoney(d.item.amount, d.item.currency, navigator.language)}</span>
                </div>
                <p className={d.due_on < today ? 'text-destructive text-xs' : 'text-muted-foreground text-xs'}>
                  {dueLabel(d.due_on, today)}
                </p>
                {recording === keyOf(d) ? (
                  <div className="bg-muted/40 rounded-lg border p-3">{renderRecorder(d, () => setRecording(null))}</div>
                ) : (
                  <div className="-ml-2 flex items-center gap-1">
                    <Button size="sm" variant="ghost" aria-label={`Record ${d.item.name}`} onClick={() => setRecording(keyOf(d))}>
                      Record
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Skip ${d.item.name}`}
                      onClick={async () => {
                        await onSkip(d)
                        setSkipped(d)
                      }}
                    >
                      Skip
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
