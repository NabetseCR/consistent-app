import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { PlansRepo } from '../data/plans-repo'
import { NewPlanForm } from './NewPlanForm'
import { PlanRow } from './PlanRow'

const plansKey = ['gospel', 'plans'] as const

/** Container: loads active plans and runs writes. Rows and the form are presentational. */
export function PlansPage({ repo }: { repo: PlansRepo }) {
  const queryClient = useQueryClient()
  const plans = useQuery({ queryKey: plansKey, queryFn: () => repo.load() })
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: plansKey }))
  const heading = <h2 className="text-xl font-semibold">Reading plans</h2>

  if (plans.isError) return <>{heading}<p role="alert">Could not load your reading plans.</p></>
  if (!plans.data) return <>{heading}<p aria-busy="true">Loading reading plans…</p></>

  return (
    <div className="flex flex-col gap-4">
      {heading}
      {plans.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">No reading plans yet.</p>
      ) : (
        <ul aria-label="Reading plans" className="flex flex-col divide-y">
          {plans.data.map((p) => (
            <PlanRow
              key={p.id}
              plan={p}
              onSetDone={(itemId, done) => after(repo.setDone(itemId, done))}
              onAddReadings={(range, startPosition) => after(repo.addReadings(p.id, range, startPosition))}
              onArchive={() => after(repo.archive(p.id))}
            />
          ))}
        </ul>
      )}
      <Card>
        <CardHeader><CardTitle>New plan</CardTitle></CardHeader>
        <CardContent>
          <NewPlanForm onCreate={(name, range) => after(repo.create(name, range))} />
        </CardContent>
      </Card>
    </div>
  )
}
