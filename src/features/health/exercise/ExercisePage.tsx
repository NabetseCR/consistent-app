import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { addDays, weekStart } from '@/lib/month'
import type { ExerciseRepo } from '../data/exercise-repo'
import { ExerciseForm } from './ExerciseForm'
import { WeeklyMinutes } from './WeeklyMinutes'

const WEEKS = 8

/** Container: the last 8 weeks of sessions and their weekly minutes. */
export function ExercisePage({ repo, today = new Date().toLocaleDateString('en-CA') }: { repo: ExerciseRepo; today?: string }) {
  const queryClient = useQueryClient()
  const thisWeek = weekStart(today)
  const from = addDays(thisWeek, -7 * (WEEKS - 1))
  const data = useQuery({ queryKey: ['health', 'exercise', from], queryFn: () => repo.load(from) })
  const [confirming, setConfirming] = useState<string | null>(null)
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: ['health', 'exercise'] }))
  const heading = <h2 className="text-xl font-semibold">Exercise</h2>

  if (data.isError) return <>{heading}<p role="alert">Could not load your exercise.</p></>
  if (!data.data) return <>{heading}<p aria-busy="true">Loading exercise…</p></>

  const { entries, weeks } = data.data
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <Card>
        <CardHeader><CardTitle>Minutes per week</CardTitle></CardHeader>
        <CardContent><WeeklyMinutes thisWeek={thisWeek} weeks={weeks} count={WEEKS} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Log exercise</CardTitle></CardHeader>
        <CardContent><ExerciseForm today={today} onAdd={(e) => after(repo.add(e))} /></CardContent>
      </Card>
      {entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">No exercise logged in the last 8 weeks.</p>
      ) : (
        <ul aria-label="Exercise sessions" className="flex flex-col divide-y">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3">
                <span className="font-medium">{e.kind}</span>
                <span className="text-muted-foreground">{e.done_on}</span>
                <span className="text-muted-foreground">{e.intensity ? `${e.minutes} min · ${e.intensity}` : `${e.minutes} min`}</span>
                <span className="ml-auto flex gap-1">
                  {confirming === e.id ? (
                    <>
                      <Button size="sm" variant="destructive" onClick={() => void after(repo.remove(e.id))}>Confirm delete</Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" aria-label={`Delete ${e.kind} on ${e.done_on}`} onClick={() => setConfirming(e.id)}>
                      Delete
                    </Button>
                  )}
                </span>
              </div>
              {e.notes && <p className="text-muted-foreground">{e.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
