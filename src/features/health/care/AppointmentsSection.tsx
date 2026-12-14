import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { AppointmentsRepo, Category } from '../data/appointments-repo'
import { remindersText } from '../domain/reminders'
import { NewAppointmentForm } from './NewAppointmentForm'

export const categoryLabel: Record<Category, string> = { medical: 'Medical', dental: 'Dental', other: 'Other' }

/** Container: upcoming appointments and the form to add one. */
export function AppointmentsSection({ repo }: { repo: AppointmentsRepo }) {
  const queryClient = useQueryClient()
  const data = useQuery({ queryKey: ['health', 'care', 'appointments'], queryFn: () => repo.upcoming() })
  const [confirming, setConfirming] = useState<string | null>(null)
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: ['health', 'care', 'appointments'] }))

  if (data.isError) return <p role="alert">Could not load your appointments.</p>
  if (!data.data) return <p aria-busy="true">Loading appointments…</p>

  const { timezone, appointments } = data.data
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: timezone })
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone })
  const sorted = [...appointments].sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  return (
    <Card>
      <CardHeader><CardTitle>Appointments</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sorted.length === 0 ? (
          <p className="text-muted-foreground text-sm">No upcoming appointments.</p>
        ) : (
          <ul aria-label="Upcoming appointments" className="flex flex-col divide-y">
            {sorted.map((a) => {
              const label = `${a.provider} on ${day.format(new Date(a.starts_at))}`
              return (
                <li key={a.id} aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                  <span className="font-medium">{day.format(new Date(a.starts_at))}</span>
                  <span className="tabular-nums">{clock.format(new Date(a.starts_at))}</span>
                  <span>{a.provider}</span>
                  <span className="ml-auto flex gap-1">
                    {confirming === a.id ? (
                      <>
                        <Button size="sm" variant="destructive" onClick={() => void after(repo.remove(a.id))}>Confirm delete</Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" aria-label={`Delete ${label}`} onClick={() => setConfirming(a.id)}>Delete</Button>
                    )}
                  </span>
                  <span className="text-muted-foreground w-full">
                    {categoryLabel[a.category]}{a.is_cleaning ? ' · Cleaning' : ''}{a.reason ? ` · ${a.reason}` : ''}
                  </span>
                  <span className="text-muted-foreground w-full text-xs">{remindersText(a.remind_before)}</span>
                </li>
              )
            })}
          </ul>
        )}
        <NewAppointmentForm onAdd={(a) => after(repo.add(a))} />
      </CardContent>
    </Card>
  )
}
