import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { DebtsRepo } from '../data/debts-repo'
import { financeKeys } from '../data/query-keys'
import { DebtRow } from './DebtRow'
import { NewDebtForm } from './NewDebtForm'

type Props = { repo: DebtsRepo; today?: string }

/** Container: loading and writes. DebtRow and NewDebtForm are presentational. */
export function DebtsPage({ repo }: Props) {
  const queryClient = useQueryClient()
  const debts = useQuery({ queryKey: financeKeys.debts, queryFn: () => repo.load() })
  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.debts })
  const heading = <h2 className="text-xl font-semibold">Debts</h2>

  if (debts.isError) return <>{heading}<p role="alert">Could not load your debts.</p></>
  if (!debts.data) return <>{heading}<p aria-busy="true">Loading debts…</p></>

  const { bookId } = debts.data
  const active = debts.data.debts.filter((d) => !d.archived_at)
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <p className="text-muted-foreground text-sm">
        Log payments as an expense in{' '}
        <Link to="/finances/transactions" className="text-foreground underline">Transactions</Link> and choose “Pays …”. It
        counts in your budget too.
      </p>
      <Card>
        <CardContent>
          {active.length === 0 ? (
            <p className="text-muted-foreground text-sm">No debts. Nice.</p>
          ) : (
            <ul aria-label="Debts" className="flex flex-col divide-y">
              {active.map((d) => (
                <DebtRow
                  key={d.debt_id}
                  debt={d}
                  onArchive={async () => {
                    await repo.archive(d.debt_id)
                    await refresh()
                  }}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>New debt</CardTitle></CardHeader>
        <CardContent>
          <NewDebtForm
            onAdd={async (debt) => {
              await repo.add(bookId, debt)
              await refresh()
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}
