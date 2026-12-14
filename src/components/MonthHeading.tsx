import { Button } from '@/components/ui/button'
import { monthLabel, shiftMonth } from '@/lib/month'

/** Screen title plus the ‹ month › switcher shared by month-based screens. */
export function MonthHeading({ title, month, onChange }: { title: string; month: string; onChange: (month: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <h2 className="text-xl font-semibold">{title}</h2>
      <span className="ml-auto flex items-center gap-1">
        <Button size="sm" variant="ghost" aria-label="Previous month" onClick={() => onChange(shiftMonth(month, -1))}>‹</Button>
        <span className="min-w-32 text-center text-sm">{monthLabel(month)}</span>
        <Button size="sm" variant="ghost" aria-label="Next month" onClick={() => onChange(shiftMonth(month, 1))}>›</Button>
      </span>
    </div>
  )
}
