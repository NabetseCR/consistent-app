import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Intensity, NewExerciseEntry } from '../data/exercise-repo'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const suggestions = ['Walking', 'Running', 'Cycling', 'Swimming', 'Strength', 'Yoga']

export function ExerciseForm({ today, onAdd }: { today: string; onAdd: (entry: NewExerciseEntry) => Promise<void> }) {
  const [kind, setKind] = useState('')
  const [minutes, setMinutes] = useState('')
  const [intensity, setIntensity] = useState<Intensity | ''>('')
  const [date, setDate] = useState(today)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!kind.trim()) return setError('Say what kind of exercise it was.')
    const n = minutes.trim() ? Number(minutes) : NaN
    if (!(Number.isInteger(n) && n >= 1 && n <= 1440)) return setError('Minutes must be a whole number from 1 to 1440.')
    try {
      await onAdd({ done_on: date || today, kind: kind.trim(), minutes: n, intensity: intensity || null, notes: notes.trim() || null })
      setKind('')
      setMinutes('')
      setIntensity('')
      setNotes('')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="Log exercise" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Type" list="exercise-kinds" placeholder="Type" maxLength={40} className="h-8 min-w-0 flex-1"
          value={kind} onChange={(e) => setKind(e.target.value)} />
        <datalist id="exercise-kinds">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        <Input aria-label="Minutes" inputMode="numeric" placeholder="Min" className="h-8 w-16"
          value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <select aria-label="Intensity (optional)" className={selectClass} value={intensity}
          onChange={(e) => setIntensity(e.target.value as Intensity | '')}>
          <option value="">Intensity</option>
          <option value="light">Light</option>
          <option value="moderate">Moderate</option>
          <option value="vigorous">Vigorous</option>
        </select>
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Date
          <Input aria-label="Date" type="date" className="h-8 w-40" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <Input aria-label="Notes (optional)" placeholder="Notes (optional)" maxLength={2000} className="h-8"
        value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Log exercise</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
