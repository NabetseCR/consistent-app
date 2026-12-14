import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { DoseStatus, MedicationsRepo } from '../data/medications-repo'
import { scheduleText } from '../domain/schedule'
import { NewMedicationForm } from './NewMedicationForm'

const statusText: Record<Exclude<DoseStatus, 'pending'>, string> = { taken: 'Taken', skipped: 'Skipped' }

/** Container: today's doses (mark taken or skipped) and the medication list. */
export function MedicationsSection({ repo, today = new Date().toLocaleDateString('en-CA') }: { repo: MedicationsRepo; today?: string }) {
  const queryClient = useQueryClient()
  const data = useQuery({ queryKey: ['health', 'care', 'medications'], queryFn: () => repo.load() })
  const [confirming, setConfirming] = useState<string | null>(null)
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: ['health', 'care', 'medications'] }))

  if (data.isError) return <p role="alert">Could not load your medications.</p>
  if (!data.data) return <p aria-busy="true">Loading medications…</p>

  const { timezone, doses, medications } = data.data
  // Times in the profile's zone: the same zone the doses were scheduled in.
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone })
  const sorted = [...doses].sort((a, b) => a.due_at.localeCompare(b.due_at))

  return (
    <>
      <Card>
        <CardHeader><CardTitle>Today's doses</CardTitle></CardHeader>
        <CardContent>
          {sorted.length === 0 ? (
            <p className="text-muted-foreground text-sm">No doses due today.</p>
          ) : (
            <ul aria-label="Today's doses" className="flex flex-col divide-y">
              {sorted.map((d) => {
                const at = clock.format(new Date(d.due_at))
                return (
                  <li key={d.id} aria-label={`${d.name} at ${at}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="font-medium tabular-nums">{at}</span>
                    <span>{d.name}</span>
                    <span className="text-muted-foreground">{d.dose}</span>
                    <span className="ml-auto flex items-center gap-1">
                      {d.status === 'pending' ? (
                        <>
                          <Button size="sm" onClick={() => void after(repo.mark(d.id, 'taken'))}>Taken</Button>
                          <Button size="sm" variant="ghost" onClick={() => void after(repo.mark(d.id, 'skipped'))}>Skip</Button>
                        </>
                      ) : (
                        <>
                          <span className={d.status === 'taken' ? 'font-medium' : 'text-muted-foreground'}>{statusText[d.status]}</span>
                          <Button size="sm" variant="ghost" onClick={() => void after(repo.mark(d.id, 'pending'))}>Undo</Button>
                        </>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Medications</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {medications.length === 0 ? (
            <p className="text-muted-foreground text-sm">No medications.</p>
          ) : (
            <ul aria-label="Medications" className="flex flex-col divide-y">
              {medications.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                  <span className="font-medium">{m.name}</span>
                  <span className="text-muted-foreground">{m.dose}</span>
                  <span className="ml-auto flex gap-1">
                    {confirming === m.id ? (
                      <>
                        <Button size="sm" variant="destructive" onClick={() => void after(repo.archive(m.id))}>Confirm archive</Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" aria-label={`Archive ${m.name}`} onClick={() => setConfirming(m.id)}>Archive</Button>
                    )}
                  </span>
                  <span className="text-muted-foreground flex w-full gap-1 text-xs tabular-nums">
                    <span>{scheduleText(m.times, m.days)}</span>
                    {m.ends_on && <span>· until {m.ends_on}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <NewMedicationForm today={today} onAdd={(m) => after(repo.add(m))} />
        </CardContent>
      </Card>
    </>
  )
}
