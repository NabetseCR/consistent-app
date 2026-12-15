import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { ItineraryItem, NewItineraryItem, Trip } from '../data/trips-repo'
import { dayLabel, tripDays } from '../domain/trip-dates'

type Props = {
  trip: Trip
  items: ItineraryItem[]
  onAdd: (item: NewItineraryItem) => Promise<void>
  onRemove: (id: string) => Promise<void>
}

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const byTime = (a: ItineraryItem, b: ItineraryItem) =>
  a.starts_at === b.starts_at ? 0 : a.starts_at === null ? 1 : b.starts_at === null ? -1 : a.starts_at.localeCompare(b.starts_at)

/** Presentational: one list per trip day, plus the form to add an item. */
export function ItinerarySection({ trip, items, onAdd, onRemove }: Props) {
  const days = tripDays(trip.starts_on, trip.ends_on)
  const dayName = (day: string, i: number) => `Day ${i + 1}, ${dayLabel(day)}`
  // Items left outside the dates after the trip was shortened stay visible.
  const outside = items.filter((i) => !days.includes(i.day)).sort((a, b) => a.day.localeCompare(b.day) || byTime(a, b))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Itinerary</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {days.map((day, i) => {
          const onDay = items.filter((it) => it.day === day).sort(byTime)
          return (
            <section key={day} className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">
                Day {i + 1} <span className="text-muted-foreground font-normal">· {dayLabel(day)}</span>
              </h3>
              {onDay.length === 0 ? (
                <p className="text-muted-foreground text-sm">Nothing planned for {dayName(day, i)}.</p>
              ) : (
                <ItemList label={dayName(day, i)} items={onDay} onRemove={onRemove} />
              )}
            </section>
          )
        })}
        {outside.length > 0 && (
          <section className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold">Outside the trip dates</h3>
            <ItemList label="Outside the trip dates" items={outside} onRemove={onRemove} />
          </section>
        )}
        <NewItemForm days={days} dayName={dayName} onAdd={onAdd} />
      </CardContent>
    </Card>
  )
}

function ItemList({ label, items, onRemove }: { label: string; items: ItineraryItem[]; onRemove: (id: string) => Promise<void> }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y">
      {items.map((item) => (
        <li key={item.id} className="flex items-start gap-3 py-1.5">
          <span className="text-muted-foreground w-11 shrink-0 text-sm tabular-nums">{item.starts_at ?? ''}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">{item.title}</span>
            {item.location && <span className="text-muted-foreground text-xs">{item.location}</span>}
            {item.notes && <span className="text-muted-foreground text-xs">{item.notes}</span>}
          </span>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${item.title}`}
            onClick={() => {
              if (window.confirm(`Remove “${item.title}”?`)) void onRemove(item.id)
            }}
          >
            ×
          </Button>
        </li>
      ))}
    </ul>
  )
}

type FormProps = {
  days: string[]
  dayName: (day: string, i: number) => string
  onAdd: (item: NewItineraryItem) => Promise<void>
}

function NewItemForm({ days, dayName, onAdd }: FormProps) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const text = (key: string) => String(data.get(key) ?? '').trim() || null
    const title = text('title')
    if (!title) return setError('Say what is planned.')
    setBusy(true)
    try {
      await onAdd({ day: String(data.get('day')), starts_at: text('starts_at'), title, location: text('location'), notes: text('notes') })
      const day = String(data.get('day'))
      form.reset()
      // Keep the chosen day: items are usually added a day at a time.
      ;(form.elements.namedItem('day') as HTMLSelectElement).value = day
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form aria-label="New itinerary item" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <select name="day" aria-label="Day" className={selectClass}>
          {days.map((day, i) => (
            <option key={day} value={day}>
              {dayName(day, i).replace(',', ' ·')}
            </option>
          ))}
        </select>
        <Input name="starts_at" aria-label="Time (optional)" type="time" className="h-8 w-32" />
      </div>
      <Input name="title" aria-label="What" placeholder="What" maxLength={120} />
      <Input name="location" aria-label="Where (optional)" placeholder="Where (optional)" maxLength={200} />
      <Input name="notes" aria-label="Notes (optional)" placeholder="Notes (optional)" maxLength={2000} />
      <Button type="submit" size="sm" disabled={busy} className="self-start">
        Add to itinerary
      </Button>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </form>
  )
}
