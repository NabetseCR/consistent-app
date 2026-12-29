import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { NewMeasurement } from '../data/body-repo'
import { parseDecimal } from '../domain/body'

const outside = (n: number | null, min: number, max: number) => n === null || n < min || n > max

export function WeightForm({ today, onLog }: { today: string; onLog: (m: NewMeasurement) => Promise<void> }) {
  const [weight, setWeight] = useState('')
  const [waist, setWaist] = useState('')
  const [fat, setFat] = useState('')
  const [date, setDate] = useState(today)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const kg = parseDecimal(weight)
    const cm = parseDecimal(waist)
    const pct = parseDecimal(fat)
    if (kg === null || outside(kg, 20, 500)) return setError('Weight must be between 20 and 500 kg.')
    if (waist.trim() && outside(cm, 30, 300)) return setError('Waist must be between 30 and 300 cm.')
    if (fat.trim() && outside(pct, 2, 75)) return setError('Body fat must be between 2 and 75%.')
    const on = date || today
    if (on > today) return setError('The date cannot be in the future.')
    try {
      await onLog({ measured_on: on, weight_kg: kg, ...(cm !== null && { waist_cm: cm }), ...(pct !== null && { body_fat_pct: pct }) })
      setWeight('')
      setWaist('')
      setFat('')
      setDate(today)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="Log weight" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Weight (kg)" value={weight} onChange={setWeight} />
        <label className="text-muted-foreground flex min-w-0 flex-col gap-1 text-xs">
          Date
          <Input type="date" max={today} className="h-8 min-w-0" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <Field label="Waist (cm, optional)" value={waist} onChange={setWaist} />
        <Field label="Body fat (%, optional)" value={fat} onChange={setFat} />
      </div>
      <p className="text-muted-foreground text-xs">Logging the same day again corrects it.</p>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Log weight</Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </form>
  )
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="text-muted-foreground flex min-w-0 flex-col gap-1 text-xs">
      {label}
      <Input inputMode="decimal" maxLength={6} className="h-8" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
