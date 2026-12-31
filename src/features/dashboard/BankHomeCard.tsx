import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { BankRepo } from '@/features/finances/data/bank-repo'
import { financeKeys } from '@/features/finances/data/query-keys'

/** Container: what bank emails left to do, shown only when there is something. */
export function BankHomeCard({ bank }: { bank: BankRepo }) {
  const { data, isError } = useQuery({ queryKey: financeKeys.bank, queryFn: () => bank.load() })
  if (isError) return <p role="alert">Could not check your bank emails.</p>
  if (!data || (data.toSort.length === 0 && data.waiting.length === 0)) return null
  const [sorts, mails] = [data.toSort.length, data.waiting.length]
  return (
    <Card role="region" aria-labelledby="bank-home-heading">
      <CardHeader className="flex flex-row items-baseline justify-between gap-2">
        <h2 id="bank-home-heading" className="text-lg font-semibold">From your bank</h2>
        <Link to="/finances/transactions" className="text-muted-foreground text-xs underline-offset-2 hover:underline">Review</Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-1 text-sm">
        {sorts > 0 && <p>{sorts} {sorts === 1 ? 'transaction needs' : 'transactions need'} a category</p>}
        {mails > 0 && <p>{mails} {mails === 1 ? 'email needs' : 'emails need'} you</p>}
      </CardContent>
    </Card>
  )
}
