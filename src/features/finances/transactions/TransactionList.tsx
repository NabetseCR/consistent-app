import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { Category } from '../data/catalog-repo'
import type { Transaction } from '../data/transactions-repo'
import { formatMoney } from '../domain/money'

type Props = {
  transactions: Transaction[]
  categories: Category[]
  /** Names of debts and goals by id, for the "Pays …" / "Funds …" tag. */
  linkNames: Map<string, string>
  tripNames: Map<string, string>
  base: string
  emptyText: string
  onDelete: (id: string) => Promise<void>
  /** The inline editor for a row; `close` puts the row back. One row at a time. */
  renderEditor: (t: Transaction, close: () => void) => ReactNode
}

export function TransactionList({ transactions, categories, linkNames, tripNames, base, emptyText, onDelete, renderEditor }: Props) {
  const locale = navigator.language
  const [confirming, setConfirming] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const nameOf = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Unknown category'

  if (transactions.length === 0) return <p className="text-muted-foreground text-sm">{emptyText}</p>
  return (
    <ul aria-label="Transactions" className="flex flex-col divide-y">
      {transactions.map((t) => {
        const amount = formatMoney(t.amount, t.currency, locale)
        const signed = t.kind === 'income' ? `+${amount}` : amount
        if (editing === t.id) {
          return (
            <li key={t.id} className="py-3">
              <div className="bg-muted/40 rounded-lg border p-3">
                <p className="text-muted-foreground mb-2 text-xs font-medium">Editing {nameOf(t.category_id)} · {amount}</p>
                {renderEditor(t, () => setEditing(null))}
              </div>
            </li>
          )
        }
        return (
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="font-medium">{nameOf(t.category_id)}</span>
            <span className="text-muted-foreground">{t.occurred_on}</span>
            {t.debt_id && <span className="bg-muted rounded px-1.5 text-xs">Pays {linkNames.get(t.debt_id) ?? 'a debt'}</span>}
            {t.goal_id && <span className="bg-muted rounded px-1.5 text-xs">Funds {linkNames.get(t.goal_id) ?? 'a goal'}</span>}
            {t.trip_id && <span className="bg-muted rounded px-1.5 text-xs">Trip: {tripNames.get(t.trip_id) ?? 'a trip'}</span>}
            {t.note && <span className="text-muted-foreground truncate">{t.note}</span>}
            <span className="ml-auto flex items-center gap-2">
              <span className={t.kind === 'income' ? 'text-emerald-600' : ''}>{signed}</span>
              {t.currency !== base && <span className="text-muted-foreground">≈ {formatMoney(t.amount_base, base, locale)}</span>}
              {confirming === t.id ? (
                <>
                  <Button size="sm" variant="destructive" onClick={() => void onDelete(t.id)}>Confirm delete</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit ${nameOf(t.category_id)} ${amount}`}
                    onClick={() => {
                      setConfirming(null)
                      setEditing(t.id)
                    }}
                  >
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Delete ${nameOf(t.category_id)} ${amount}`} onClick={() => setConfirming(t.id)}>
                    Delete
                  </Button>
                </>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
