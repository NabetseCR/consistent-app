import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { NewTrip } from '../data/trips-repo'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

/** "Tokyo, Kyoto ," → ['Tokyo', 'Kyoto'] */
const splitPlaces = (text: string) =>
  text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)

type Props = {
  /** Home currency, and the other currencies the app can convert (they have a rate). */
  base: string
  currencies: string[]
  onAdd: (trip: NewTrip) => Promise<void>
}

export function NewTripForm({ base, currencies, onAdd }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const destinations = splitPlaces(String(data.get('destinations') ?? ''))
    const starts_on = String(data.get('starts_on') ?? '')
    const ends_on = String(data.get('ends_on') ?? '')
    const local_currency = String(data.get('local_currency') ?? '') || null
    if (!name) return setError('Enter a trip name.')
    if (destinations.length === 0) return setError('Add at least one destination.')
    if (destinations.length > 10) return setError('Use at most 10 destinations.')
    if (!starts_on || !ends_on) return setError('Pick the start and end dates.')
    if (ends_on < starts_on) return setError('The trip must end on or after its start.')
    setBusy(true)
    try {
      await onAdd({ name, destinations, starts_on, ends_on, local_currency })
      setError(null)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <form aria-label="New trip" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3">
      <Input name="name" aria-label="Trip name" placeholder="Trip name" maxLength={80} />
      <Input name="destinations" aria-label="Destinations" placeholder="Destinations, separated by commas" />
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Starts
          <Input name="starts_on" aria-label="Starts" type="date" className="h-8 w-40" />
        </label>
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Ends
          <Input name="ends_on" aria-label="Ends" type="date" className="h-8 w-40" />
        </label>
      </div>
      <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
        Local currency
        <select name="local_currency" aria-label="Local currency" className={selectClass} defaultValue="">
          <option value="">Same as home ({base})</option>
          {currencies.filter((c) => c !== base).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" size="sm" disabled={busy} className="self-start">
        Create trip
      </Button>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </form>
  )
}
