/** A thin ratio bar (dataviz "meter"): fill on a lighter track of the same hue, red when over. */
export function Meter({ label, fill, valueText, over = false }: { label: string; fill: number; valueText: string; over?: boolean }) {
  const clamped = Math.min(Math.max(fill, 0), 1)
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={clamped}
      aria-valuetext={valueText}
      className="h-2 overflow-hidden rounded-full bg-[var(--viz-track)]"
    >
      <div className={`h-full rounded-full ${over ? 'bg-[var(--viz-over)]' : 'bg-[var(--viz-fill)]'}`} style={{ width: `${clamped * 100}%` }} />
    </div>
  )
}
