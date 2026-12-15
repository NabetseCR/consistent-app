import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { bookingKinds, type Booking, type BookingKind, type BookingsRepo, type NewBooking } from '../data/bookings-repo'
import { tripKeys } from '../data/query-keys'

type Props = { repo: BookingsRepo; bookId: string; tripId: string }

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
// Matches the database check: only http(s) links are ever rendered.
const SAFE_URL = /^https?:\/\/\S+$/i

function kindLabel(kind: BookingKind) {
  switch (kind) {
    case 'flight': return 'Flight'
    case 'lodging': return 'Lodging'
    case 'car': return 'Car'
    case 'other': return 'Other'
  }
}

const timeFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
// Intl puts thin and narrow no-break spaces around the dash and before AM/PM.
const plain = (s: string) => s.replace(/[\u2009\u202f]/g, ' ')

/** "Jan 14, 9:30 AM – 3:05 PM", in the device's time zone. */
export function bookingTimes(starts: string | null, ends: string | null): string | null {
  if (starts && ends) return plain(timeFormat.formatRange(new Date(starts), new Date(ends)))
  if (starts) return plain(timeFormat.format(new Date(starts)))
  if (ends) return `Until ${plain(timeFormat.format(new Date(ends)))}`
  return null
}

/** Container: the trip's bookings and the form to add one. */
export function BookingsSection({ repo, bookId, tripId }: Props) {
  const queryClient = useQueryClient()
  const key = tripKeys.bookings(tripId)
  const query = useQuery({ queryKey: key, queryFn: () => repo.load(tripId) })
  const [error, setError] = useState<string | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })

  return (
    <Card role="region" aria-labelledby="bookings-heading">
      <CardHeader>
        <h3 id="bookings-heading" className="font-semibold">Bookings</h3>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {query.isPending && <p aria-busy="true">Loading bookings…</p>}
        {query.isError && <p role="alert">Could not load the bookings.</p>}
        {query.data && (
          <>
            {query.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">No bookings yet.</p>
            ) : (
              <ul aria-label="Bookings" className="flex flex-col divide-y">
                {query.data.map((b) => (
                  <BookingRow
                    key={b.id}
                    booking={b}
                    onRemove={async () => {
                      try {
                        setError(null)
                        await repo.remove(b.id)
                        await refresh()
                      } catch (e) {
                        setError((e as Error).message)
                      }
                    }}
                  />
                ))}
              </ul>
            )}
            {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
            <NewBookingForm
              onAdd={async (booking) => {
                await repo.add(bookId, tripId, booking)
                await refresh()
              }}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function BookingRow({ booking: b, onRemove }: { booking: Booking; onRemove: () => Promise<void> }) {
  const times = bookingTimes(b.starts_at, b.ends_at)
  return (
    <li className="flex items-start gap-2 py-2 text-sm">
      <div className="flex flex-1 flex-col gap-0.5">
        <span className="font-medium">{kindLabel(b.kind)} · {b.provider}</span>
        {b.confirmation_code && <span>Code <span className="font-mono">{b.confirmation_code}</span></span>}
        {times && <span className="text-muted-foreground">{times}</span>}
        {b.url && SAFE_URL.test(b.url) && (
          <a href={b.url} target="_blank" rel="noopener noreferrer" className="w-fit underline underline-offset-2">
            Open booking
          </a>
        )}
        {b.notes && <span className="text-muted-foreground whitespace-pre-line">{b.notes}</span>}
      </div>
      <Button size="sm" variant="ghost" aria-label={`Remove ${b.provider}`} onClick={() => void onRemove()}>
        ✕
      </Button>
    </li>
  )
}

const text = (data: FormData, name: string) => String(data.get(name) ?? '').trim()
/** datetime-local is wall time on this device; store the instant. */
const instant = (local: string) => (local ? new Date(local).toISOString() : null)

function NewBookingForm({ onAdd }: { onAdd: (booking: NewBooking) => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Remounting the form is the reset: no stale values left in uncontrolled fields.
  const [round, setRound] = useState(0)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const provider = text(data, 'provider')
    const url = text(data, 'url')
    const starts_at = instant(text(data, 'starts_at'))
    const ends_at = instant(text(data, 'ends_at'))
    if (!provider) return setError('Enter the airline, hotel or company.')
    if (url && !SAFE_URL.test(url)) return setError('Links must start with http:// or https://.')
    if (starts_at && ends_at && ends_at < starts_at) return setError('The booking must end after it starts.')
    setError(null)
    setBusy(true)
    try {
      await onAdd({
        kind: text(data, 'kind') as BookingKind,
        provider,
        confirmation_code: text(data, 'confirmation_code') || null,
        starts_at,
        ends_at,
        url: url || null,
        notes: text(data, 'notes') || null,
      })
      setRound((r) => r + 1)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const label = 'text-muted-foreground flex flex-col gap-1 text-xs'
  return (
    <form key={round} aria-label="New booking" className="flex flex-col gap-2" noValidate onSubmit={(e) => void submit(e)}>
      <div className="flex flex-wrap items-end gap-2">
        <label className={label}>
          Type
          <select name="kind" aria-label="Type" className={selectClass} defaultValue="flight">
            {bookingKinds.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
          </select>
        </label>
        <label className={label}>
          With
          <Input name="provider" aria-label="With" placeholder="Airline, hotel…" maxLength={120} className="h-8 w-44" />
        </label>
        <label className={label}>
          Confirmation code (optional)
          <Input name="confirmation_code" aria-label="Confirmation code (optional)" maxLength={60} className="h-8 w-36 font-mono" />
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className={label}>
          Starts (optional)
          <Input name="starts_at" aria-label="Starts (optional)" type="datetime-local" className="h-8 w-52" />
        </label>
        <label className={label}>
          Ends (optional)
          <Input name="ends_at" aria-label="Ends (optional)" type="datetime-local" className="h-8 w-52" />
        </label>
      </div>
      <Input name="url" aria-label="Link (optional)" type="url" inputMode="url" placeholder="Link (optional)" maxLength={500} className="h-8" />
      <Input name="notes" aria-label="Notes (optional)" placeholder="Notes (optional)" maxLength={2000} className="h-8" />
      <Button type="submit" size="sm" disabled={busy} className="self-start">Add booking</Button>
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
    </form>
  )
}
