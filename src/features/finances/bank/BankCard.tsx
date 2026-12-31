import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { BankMail, BankRepo, ToSort } from '../data/bank-repo'
import type { Category } from '../data/catalog-repo'
import { financeKeys } from '../data/query-keys'
import { formatMoney } from '../domain/money'

const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const day = (iso: string) => dayFormat.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
const nameOf = (x: ToSort | BankMail) => x.merchant ?? x.subject ?? 'Bank email'

/**
 * What bank emails leave to the owner: new stores to sort (once each), and
 * emails the app would not log by guessing. Hidden when there is nothing.
 */
export function BankCard({ repo, categories, renderForm, onChanged }: {
  repo: BankRepo
  categories: Category[]
  /** A transaction form filled with what the email says. */
  renderForm: (mail: BankMail, close: () => void) => ReactNode
  onChanged: () => Promise<unknown>
}) {
  const bank = useQuery({ queryKey: financeKeys.bank, queryFn: () => repo.load() })
  const [logging, setLogging] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (bank.isError) return <p role="alert">Could not check your bank emails.</p>
  if (!bank.data || (bank.data.toSort.length === 0 && bank.data.waiting.length === 0 && !done)) return null

  async function run(action: () => Promise<string | null>) {
    setError(null)
    setDone(null)
    try {
      setDone(await action())
      await onChanged()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const sort = (t: ToSort, category: Category) =>
    run(async () => {
      const count = await repo.sort(t.id, category.id)
      if (!t.merchant) return `Sorted into ${category.name}.`
      return `Sorted ${count} from ${t.merchant}. Next time it goes to ${category.name} by itself.`
    })
  const quietly = (action: Promise<void>) => run(() => action.then(() => null))

  return (
    <Card role="region" aria-labelledby="bank-heading">
      <CardHeader><CardTitle id="bank-heading">From your bank</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {done && <p role="status" className="text-muted-foreground">{done}</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {bank.data.toSort.length > 0 && (
          <>
            <p className="text-muted-foreground text-xs">Logged. Choose a category once and the store is remembered.</p>
            <ul aria-label="To sort" className="flex flex-col divide-y">
              {bank.data.toSort.map((t) => (
                <li key={t.id} aria-label={nameOf(t)} className="flex flex-col gap-1.5 py-2">
                  <Line item={t} on={t.occurred_on} />
                  <select
                    aria-label={`Category for ${nameOf(t)}`}
                    className="border-input h-8 rounded-md border bg-transparent px-2 text-sm"
                    value=""
                    onChange={(e) => {
                      const category = categories.find((c) => c.id === e.target.value)
                      if (category) void sort(t, category)
                    }}
                  >
                    <option value="">Choose category…</option>
                    {categories.filter((c) => c.kind === t.kind && !c.archived_at && c.id !== t.category_id).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </>
        )}
        {bank.data.waiting.length > 0 && (
          <ul aria-label="Needs you" className="flex flex-col divide-y">
            {bank.data.waiting.map((m) => (
              <li key={m.id} aria-label={nameOf(m)} className="flex flex-col gap-1.5 py-2">
                <Line item={m} on={m.occurred_on ?? m.received_at} />
                <p className="text-muted-foreground text-xs">{reasonFor(m)}</p>
                {logging === m.id && <div className="bg-muted/40 rounded-lg border p-3">{renderForm(m, () => setLogging(null))}</div>}
                <div className="-ml-2 flex flex-wrap items-center gap-1">
                  {m.action_url ? (
                    <a href={m.action_url} target="_blank" rel="noopener noreferrer" className="px-2 text-sm font-medium underline underline-offset-2">
                      Confirm forwarding
                    </a>
                  ) : (
                    <>
                      {m.match_id && (
                        <Button size="sm" variant="ghost" aria-label={`${nameOf(m)} is already logged`} onClick={() => void quietly(repo.link(m.id, m.match_id!))}>
                          Already logged
                        </Button>
                      )}
                      {logging !== m.id && (
                        <Button size="sm" variant="ghost" aria-label={`Log ${nameOf(m)}`} onClick={() => setLogging(m.id)}>Log</Button>
                      )}
                    </>
                  )}
                  <Button size="sm" variant="ghost" aria-label={`Dismiss ${nameOf(m)}`} onClick={() => void quietly(repo.dismiss(m.id))}>Dismiss</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function reasonFor(m: BankMail) {
  if (m.action_url) return 'Gmail asks you to confirm the forwarding. Open the link, then dismiss this.'
  if (m.status === 'unreadable') return 'Could not read this email. Check it and log it by hand.'
  if (m.match_id) return 'This looks like one you already logged.'
  return 'Not logged by itself. Check it, then log it or dismiss it.'
}

function Line({ item, on }: { item: ToSort | BankMail; on: string }) {
  const money = item.amount && item.currency ? formatMoney(item.amount, item.currency, navigator.language) : null
  const incoming = item.kind === 'income' || item.kind === 'refund'
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <span className="font-medium break-words">{nameOf(item)}</span>
      <span className="tabular-nums">
        {money && <span className={incoming ? 'text-emerald-600' : ''}>{incoming ? '+' : ''}{money} · </span>}
        <span className="text-muted-foreground">{day(on)}</span>
      </span>
    </div>
  )
}
