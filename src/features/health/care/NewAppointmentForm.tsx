import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Category, NewAppointment } from '../data/appointments-repo'
import { reminderOptions } from '../domain/reminders'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

export function NewAppointmentForm({ onAdd }: { onAdd: (a: NewAppointment) => Promise<void> }) {
  const [provider, setProvider] = useState('')
  const [category, setCategory] = useState<Category>('medical')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('09:00')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [cleaning, setCleaning] = useState(false)
  const [remind, setRemind] = useState<number[]>([1440, 60])
  const [error, setError] = useState<string | null>(null)

  const toggle = (m: number) => setRemind(remind.includes(m) ? remind.filter((x) => x !== m) : [...remind, m])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!provider.trim()) return setError('Say who the appointment is with.')
    if (!date) return setError('Pick a date.')
    try {
      await onAdd({
        // Read in the device's zone, which the profile adopted (see adoptDeviceTimezone).
        starts_at: new Date(`${date}T${time || '09:00'}`).toISOString(),
        provider: provider.trim(), category, reason: reason.trim() || null, notes: notes.trim() || null,
        is_cleaning: category === 'dental' && cleaning, remind_before: [...remind].sort((a, b) => b - a),
      })
      setProvider('')
      setDate('')
      setReason('')
      setNotes('')
      setCleaning(false)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="New appointment" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Provider" placeholder="Provider" maxLength={100} className="h-8 min-w-0 flex-1"
          value={provider} onChange={(e) => setProvider(e.target.value)} />
        <select aria-label="Category" className={selectClass} value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          <option value="medical">Medical</option>
          <option value="dental">Dental</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Date" type="date" className="h-8 w-40" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input aria-label="Time" type="time" className="h-8 w-32" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <Input aria-label="Reason (optional)" placeholder="Reason (optional)" maxLength={200} className="h-8"
        value={reason} onChange={(e) => setReason(e.target.value)} />
      <Input aria-label="Notes (optional)" placeholder="Notes (optional)" maxLength={2000} className="h-8"
        value={notes} onChange={(e) => setNotes(e.target.value)} />
      {category === 'dental' && (
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={cleaning} onChange={(e) => setCleaning(e.target.checked)} />This is a cleaning
        </label>
      )}
      <fieldset className="flex flex-wrap gap-3">
        <legend className="text-muted-foreground mb-1 text-xs">Remind me</legend>
        {reminderOptions.map((o) => (
          <label key={o.minutes} className="flex items-center gap-1.5">
            <input type="checkbox" checked={remind.includes(o.minutes)} onChange={() => toggle(o.minutes)} />
            {o.label} before
          </label>
        ))}
      </fieldset>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Add appointment</Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </form>
  )
}
