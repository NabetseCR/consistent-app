import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { GoalsRepo } from '../data/goals-repo'
import { financeKeys } from '../data/query-keys'
import { GoalRow } from './GoalRow'
import { NewGoalForm } from './NewGoalForm'

type Props = { repo: GoalsRepo; today?: string }

/** Container: loading and writes. GoalRow and NewGoalForm are presentational. */
export function GoalsPage({ repo, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const queryClient = useQueryClient()
  const goals = useQuery({ queryKey: financeKeys.goals, queryFn: () => repo.load() })
  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.goals })
  const heading = <h2 className="text-xl font-semibold">Goals</h2>

  if (goals.isError) return <>{heading}<p role="alert">Could not load your goals.</p></>
  if (!goals.data) return <>{heading}<p aria-busy="true">Loading goals…</p></>

  const { bookId } = goals.data
  const active = goals.data.goals.filter((g) => !g.archived_at)
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <p className="text-muted-foreground text-sm">
        Add money by logging an expense in{' '}
        <Link to="/finances/transactions" className="text-foreground underline">Transactions</Link> and choosing “Funds …”. It
        counts in your budget too.
      </p>
      <Card>
        <CardContent>
          {active.length === 0 ? (
            <p className="text-muted-foreground text-sm">No goals yet.</p>
          ) : (
            <ul aria-label="Goals" className="flex flex-col divide-y">
              {active.map((g) => (
                <GoalRow
                  key={g.goal_id}
                  goal={g}
                  onWithdraw={async (amount) => {
                    await repo.withdraw(bookId, g, { amount, occurred_on: today, note: null })
                    await refresh()
                  }}
                  onArchive={async () => {
                    await repo.archive(g.goal_id)
                    await refresh()
                  }}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>New goal</CardTitle></CardHeader>
        <CardContent>
          <NewGoalForm
            onAdd={async (goal) => {
              await repo.add(bookId, goal)
              await refresh()
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}
