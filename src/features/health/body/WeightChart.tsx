import { useState, type PointerEvent } from 'react'
import type { Measurement } from '../data/body-repo'
import { formatDay } from '../domain/body'

const W = 340
const H = 150
const PAD = 6 // room for the dots at the edges

const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000

/** Daily weights as dots and their 7-day average as the line. Touch or hover reads out the nearest day. */
export function WeightChart({ points }: { points: Measurement[] }) {
  const [picked, setPicked] = useState<string | null>(null)
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last || first === last) return null

  const values = points.flatMap((p) => [p.weight_kg, p.week_avg])
  const low = Math.floor(Math.min(...values))
  const high = Math.max(Math.ceil(Math.max(...values)), low + 1)
  const start = dayNumber(first.measured_on)
  const span = dayNumber(last.measured_on) - start
  const x = (p: Measurement) => PAD + ((dayNumber(p.measured_on) - start) / span) * (W - 2 * PAD)
  const y = (kg: number) => PAD + ((high - kg) / (high - low)) * (H - 2 * PAD)
  const shown = points.find((p) => p.id === picked) ?? last

  function pick(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const at = ((e.clientX - box.left) / box.width) * W
    setPicked(points.reduce((best, p) => (Math.abs(x(p) - at) < Math.abs(x(best) - at) ? p : best)).id)
  }

  return (
    <figure className="flex max-w-xl flex-col gap-1 text-sm">
      <p className="tabular-nums">
        <span className="font-medium">{formatDay(shown.measured_on)}</span>: {shown.weight_kg} kg, average {shown.week_avg} kg
      </p>
      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        <div aria-hidden="true" className="text-muted-foreground flex flex-col justify-between text-right text-xs tabular-nums">
          <span>{high} kg</span>
          <span>{low} kg</span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" className="w-full touch-pan-y"
          aria-label={`Weight from ${formatDay(first.measured_on)} to ${formatDay(last.measured_on)}. The 7-day average went from ${first.week_avg} to ${last.week_avg} kg.`}
          onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setPicked(null)}>
          {[high, low].map((kg) => (
            <line key={kg} x1={0} x2={W} y1={y(kg)} y2={y(kg)} className="stroke-border" strokeWidth={1} />
          ))}
          <line x1={x(shown)} x2={x(shown)} y1={0} y2={H} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="2 3" />
          {points.map((p) => <circle key={p.id} cx={x(p)} cy={y(p.weight_kg)} r={2.5} className="fill-muted-foreground" opacity={0.6} />)}
          <polyline points={points.map((p) => `${x(p)},${y(p.week_avg)}`).join(' ')} fill="none" stroke="var(--viz-fill)"
            strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(shown)} cy={y(shown.week_avg)} r={4} fill="var(--viz-fill)" className="stroke-card" strokeWidth={2} />
        </svg>
        <span />
        <div aria-hidden="true" className="text-muted-foreground flex justify-between text-xs">
          <span>{formatDay(first.measured_on)}</span>
          <span>{formatDay(last.measured_on)}</span>
        </div>
      </div>
      <figcaption className="text-muted-foreground flex flex-wrap gap-x-4 text-xs">
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 bg-[var(--viz-fill)]" />7-day average</span>
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="bg-muted-foreground size-1.5 rounded-full" />Each day</span>
      </figcaption>
    </figure>
  )
}
