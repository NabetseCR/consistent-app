import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { financeKeys } from '@/features/finances/data/query-keys'
import type { RecurringRepo } from '@/features/finances/data/recurring-repo'
import { formatMoney } from '@/features/finances/domain/money'
import { dueLabel } from '@/features/finances/recurring/DueCard'

type Props = { recurring: RecurringRepo; today?: string }

/**
 * Container: recurring items waiting to be recorded, shown only when there are
 * some. Recording and skipping happen in Transactions, the one place that does it.
 */
export function RecurringCard({ recurring, today = new Date().toLocaleDateString('en-CA') }: Props) {
  // The Transactions Due card's key: recording there refreshes this.
  const due = useQuery({ queryKey: financeKeys.due(today), queryFn: () => recurring.due(today) })
  if (!due.isError && !due.data?.length) return null
  const locale = navigator.language

  return (
    <Card role="region" aria-labelledby="due-home-heading">
      <CardHeader className="flex flex-row items-baseline justify-between gap-2">
        <h2 id="due-home-heading" className="text-lg font-semibold">Due</h2>
        <Link to="/finances/transactions" className="text-muted-foreground text-xs underline-offset-2 hover:underline">
          Record or skip
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {due.isError && <p role="alert">Could not check recurring items.</p>}
        {due.data && (
          <>
            <p>{due.data.length} recurring {due.data.length === 1 ? 'item' : 'items'} to record</p>
            <ul aria-label="Due recurring items" className="flex flex-col gap-1.5">
              {due.data.map((d) => (
                <li key={`${d.item.id}@${d.due_on}`} aria-label={d.item.name} className="grid grid-cols-[1fr_auto] gap-x-3">
                  <span className="font-medium">{d.item.name}</span>
                  <span className={d.item.kind === 'income' ? 'text-right tabular-nums text-emerald-600' : 'text-right tabular-nums'}>
                    {d.item.kind === 'income' ? '+' : ''}
                    {formatMoney(d.item.amount, d.item.currency, locale)}
                  </span>
                  <span className={d.due_on < today ? 'text-destructive col-span-2 text-xs' : 'text-muted-foreground col-span-2 text-xs'}>
                    {dueLabel(d.due_on, today)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
