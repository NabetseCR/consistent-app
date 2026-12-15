import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { PlansRepo } from '@/features/gospel/data/plans-repo'
import type { StudyRepo } from '@/features/gospel/data/study-repo'
import { formatRef } from '@/features/gospel/domain/bible'

type Props = { study: StudyRepo; plans: PlansRepo; today?: string; deviceTimezone?: string }

const refOf = (i: { book_code: string; chapter: number }) => formatRef({ ...i, verses: null })
const more = 'text-muted-foreground text-xs underline-offset-2 hover:underline'

/** Container: the study streak and each plan's next reading, which can be marked done here. */
export function GospelCard({
  study,
  plans,
  today = new Date().toLocaleDateString('en-CA'),
  deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone,
}: Props) {
  const queryClient = useQueryClient()
  const month = today.slice(0, 7)
  // The Study and Plans screens' keys, so Home and Gospel stay in sync.
  const log = useQuery({ queryKey: ['gospel', 'study', month], queryFn: () => study.loadMonth(month, deviceTimezone) })
  const active = useQuery({ queryKey: ['gospel', 'plans'], queryFn: () => plans.load() })
  const markDone = async (itemId: string) => {
    await plans.setDone(itemId, true)
    await queryClient.invalidateQueries({ queryKey: ['gospel', 'plans'] })
  }

  const reading = (active.data ?? []).flatMap((p) => {
    const next = p.items.find((i) => i.position === p.next_position)
    return next ? [{ plan: p, next }] : []
  })

  return (
    <Card role="region" aria-labelledby="gospel-heading">
      <CardHeader className="flex flex-row items-baseline justify-between gap-2">
        <h2 id="gospel-heading" className="text-lg font-semibold">Gospel</h2>
        <Link to="/gospel/plans" className={more}>Plans</Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {(log.isError || active.isError) && <p role="alert">Could not load your study and plans.</p>}
        {log.data && (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium tabular-nums">
              {log.data.streak.current_streak}-day study streak · longest {log.data.streak.longest_streak}
            </span>
            {/* "today" in the profile's zone, from the study_streak view. */}
            <span className="text-muted-foreground">
              {log.data.entries.some((e) => e.studied_on === log.data.streak.today) ? 'Studied today.' : 'Not studied yet today.'}
            </span>
          </div>
        )}
        {active.data &&
          (reading.length === 0 ? (
            <p className="text-muted-foreground">No reading plan for today.</p>
          ) : (
            <ul aria-label="Today’s readings" className="flex flex-col divide-y">
              {reading.map(({ plan, next }) => (
                <li key={plan.id} aria-label={plan.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="flex flex-col">
                    <span className="font-medium">{refOf(next)}</span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {plan.name} · {plan.done} of {plan.total}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    aria-label={`Mark ${refOf(next)} done`}
                    onClick={() => void markDone(next.id)}
                  >
                    Done
                  </Button>
                </li>
              ))}
            </ul>
          ))}
      </CardContent>
    </Card>
  )
}
