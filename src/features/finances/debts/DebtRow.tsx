import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Debt, DebtKind } from '../data/debts-repo'
import { compareAmounts, formatMoney, shareOf } from '../domain/money'
import { Meter } from '@/components/Meter'

export const debtKindLabel: Record<DebtKind, string> = { loan: 'Loan', installment: 'Installment plan', card: 'Card' }

export function DebtRow({ debt: d, onArchive }: { debt: Debt; onArchive: () => Promise<void> }) {
  const locale = navigator.language
  const [confirming, setConfirming] = useState(false)
  const money = (v: string) => formatMoney(v, d.currency, locale)
  const paidOff = compareAmounts(d.remaining, '0') === 0

  return (
    <li aria-label={d.name} className="flex flex-col gap-1.5 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{d.name}</span>
        <span className="text-muted-foreground tabular-nums">
          {money(d.remaining)} left of {money(d.starting_balance)}
        </span>
      </div>
      <Meter label={d.name} fill={shareOf(d.paid, d.starting_balance) ?? 0} valueText={`${money(d.paid)} paid of ${money(d.starting_balance)}`} />
      <p className="text-muted-foreground text-xs">
        {debtKindLabel[d.kind]}
        {paidOff ? ' · Paid off' : d.installments_left !== null ? ` · ${d.installments_left} installments left` : ''}
      </p>
      <div className="flex items-center gap-2">
        {confirming ? (
          <>
            <Button size="sm" variant="destructive" onClick={() => void onArchive()}>Confirm archive</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>Archive</Button>
        )}
      </div>
    </li>
  )
}
