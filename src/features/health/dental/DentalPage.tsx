import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { DentalRepo } from '../data/dental-repo'

const intervals = [3, 4, 6, 9, 12]
const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const dateOnly = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const formatDay = (iso: string) => dateOnly.format(new Date(`${iso}T00:00:00Z`))

/** Dental: the cleaning cycle, logging a cleaning, and dental visits only. */
export function DentalPage({ repo, today = new Date().toLocaleDateString('en-CA') }: { repo: DentalRepo; today?: string }) {
  const queryClient = useQueryClient()
  const data = useQuery({ queryKey: ['health', 'dental'], queryFn: () => repo.load() })
  const after = (write: Promise<void>) =>
    write.then(() => queryClient.invalidateQueries({ queryKey: ['health'] })) // Care lists dental visits too
  const heading = <h2 className="text-xl font-semibold">Dental</h2>

  if (data.isError) return <>{heading}<p role="alert">Could not load your dental care.</p></>
  if (!data.data) return <>{heading}<p aria-busy="true">Loading dental care…</p></>

  const { timezone, status, history } = data.data
  const visitDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: timezone })
  const options = intervals.includes(status.interval_months) ? intervals : [...intervals, status.interval_months].sort((a, b) => a - b)

  return (
    <div className="flex flex-col gap-4">
      {heading}
      <Card>
        <CardContent className="flex flex-col gap-3 text-sm">
          {status.last_cleaning_on && status.next_cleaning_due ? (
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-muted-foreground text-xs">Last cleaning</dt>
                <dd className="font-medium">{formatDay(status.last_cleaning_on)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Next cleaning due</dt>
                <dd className="font-medium">
                  {formatDay(status.next_cleaning_due)}{status.next_cleaning_due < today ? ' · overdue' : ''}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-muted-foreground">No cleaning logged yet.</p>
          )}
          <label className="flex items-center gap-2">
            Clean every
            <select className={selectClass} value={status.interval_months}
              onChange={(e) => void after(repo.setInterval(Number(e.target.value)))}>
              {options.map((m) => <option key={m} value={m}>{m} months</option>)}
            </select>
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Log a cleaning</CardTitle></CardHeader>
        <CardContent><CleaningForm today={today} onLog={(c) => after(repo.logCleaning(c))} /></CardContent>
      </Card>
      {history.length > 0 && (
        <ul aria-label="Dental history" className="flex flex-col divide-y">
          {history.map((a) => (
            <li key={a.id} className="flex flex-col gap-0.5 py-2 text-sm">
              <div className="flex flex-wrap gap-x-3">
                <span className="font-medium">{visitDay.format(new Date(a.starts_at))}</span>
                <span>{a.provider}</span>
                <span className="text-muted-foreground">{a.is_cleaning ? 'Cleaning' : (a.reason ?? 'Visit')}</span>
              </div>
              {a.notes && <p className="text-muted-foreground">{a.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CleaningForm({ today, onLog }: { today: string; onLog: (c: { on: string; provider: string; notes: string | null }) => Promise<void> }) {
  const [on, setOn] = useState(today)
  const [provider, setProvider] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!provider.trim()) return setError('Say who did the cleaning.')
    try {
      await onLog({ on: on || today, provider: provider.trim(), notes: notes.trim() || null })
      setNotes('')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="Log a cleaning" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Dentist" placeholder="Dentist" maxLength={100} className="h-8 min-w-0 flex-1"
          value={provider} onChange={(e) => setProvider(e.target.value)} />
        <Input aria-label="Cleaning date" type="date" max={today} className="h-8 w-40" value={on} onChange={(e) => setOn(e.target.value)} />
      </div>
      <Input aria-label="Treatment notes (optional)" placeholder="Treatment notes (optional)" maxLength={2000} className="h-8"
        value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Log cleaning</Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </form>
  )
}
