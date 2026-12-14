import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { NewMedication } from '../data/medications-repo'
import { weekdayNames } from '../domain/schedule'

export function NewMedicationForm({ today, onAdd }: { today: string; onAdd: (m: NewMedication) => Promise<void> }) {
  const [name, setName] = useState('')
  const [dose, setDose] = useState('')
  const [time, setTime] = useState('08:00')
  const [times, setTimes] = useState<string[]>([])
  const [everyDay, setEveryDay] = useState(true)
  const [days, setDays] = useState<number[]>([])
  const [startsOn, setStartsOn] = useState(today)
  const [endsOn, setEndsOn] = useState('')
  const [error, setError] = useState<string | null>(null)

  const addTime = () => {
    if (/^\d{2}:\d{2}$/.test(time) && !times.includes(time) && times.length < 8) setTimes([...times, time].sort())
  }
  const toggleDay = (d: number) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Give the medication a name.')
    if (!dose.trim()) return setError('Say the dose, for example 500 mg.')
    if (times.length === 0) return setError('Add at least one time.')
    if (!everyDay && days.length === 0) return setError('Pick at least one day.')
    const start = startsOn || today
    if (endsOn && endsOn < start) return setError('The end date cannot come before the start.')
    try {
      await onAdd({ name: name.trim(), dose: dose.trim(), times, days: everyDay ? null : days, starts_on: start, ends_on: endsOn || null })
      setName('')
      setDose('')
      setTimes([])
      setDays([])
      setEveryDay(true)
      setEndsOn('')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="New medication" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Medication name" placeholder="Name" maxLength={100} className="h-8 min-w-0 flex-1"
          value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Dose" placeholder="Dose" maxLength={60} className="h-8 w-36"
          value={dose} onChange={(e) => setDose(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Time" type="time" className="h-8 w-32" value={time} onChange={(e) => setTime(e.target.value)} />
        <Button type="button" size="sm" variant="outline" onClick={addTime}>Add time</Button>
        {times.map((t) => (
          <button key={t} type="button" aria-label={`Remove ${t}`} onClick={() => setTimes(times.filter((x) => x !== t))}
            className="bg-accent rounded-full px-2.5 py-0.5 text-xs tabular-nums">{t} ×</button>
        ))}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Days</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-1.5"><input type="radio" name="days" checked={everyDay} onChange={() => setEveryDay(true)} />Every day</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="days" checked={!everyDay} onChange={() => setEveryDay(false)} />Specific days</label>
        </div>
        {!everyDay && (
          <div className="flex flex-wrap gap-2">
            {weekdayNames.map((label, d) => (
              <label key={label} className="flex items-center gap-1">
                <input type="checkbox" checked={days.includes(d)} onChange={() => toggleDay(d)} />{label}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Starts
          <Input aria-label="Starts on" type="date" className="h-8 w-40" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </label>
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Ends
          <Input aria-label="Ends on (optional)" type="date" className="h-8 w-40" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Add medication</Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </form>
  )
}
