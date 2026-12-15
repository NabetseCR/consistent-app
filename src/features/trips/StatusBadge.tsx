import { cn } from '@/lib/utils'
import { statusLabel, type TripStatus } from './domain/trip-dates'

/** Text always carries the status; the tint is only a secondary cue. */
export function StatusBadge({ status }: { status: TripStatus }) {
  return (
    <span
      className={cn(
        'rounded-full border px-2 py-0.5 text-xs',
        status === 'in_progress' && 'bg-foreground text-background border-transparent',
        status === 'upcoming' && 'border-foreground font-medium',
        (status === 'planning' || status === 'past') && 'text-muted-foreground',
      )}
    >
      {statusLabel(status)}
    </span>
  )
}
