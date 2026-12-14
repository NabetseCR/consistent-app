import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Goal } from '../data/goals-repo'
import { amountErrors } from '../amount-errors'
import { formatMoney, parseAmount, shareOf } from '../domain/money'
import { Meter } from '@/components/Meter'
import { monthLabel } from '@/lib/month'

type Props = { goal: Goal; onWithdraw: (amount: string) => Promise<void>; onArchive: () => Promise<void> }

export function GoalRow({ goal: g, onWithdraw, onArchive }: Props) {
  const locale = navigator.language
  const [mode, setMode] = useState<'idle' | 'withdraw' | 'archive'>('idle')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const money = (v: string) => formatMoney(v, g.currency, locale)
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(g.pct as Intl.StringNumericLiteral)
  const progress = `${money(g.saved)} of ${money(g.target_amount)}`

  async function withdraw() {
    const parsed = parseAmount(amount, locale)
    if (!parsed.ok) return setError(amountErrors[parsed.error])
    if (parsed.value === '0.00') return setError('Enter an amount greater than 0.')
    try {
      await onWithdraw(parsed.value)
      setMode('idle')
      setAmount('')
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <li aria-label={g.name} className="flex flex-col gap-1.5 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{g.name}</span>
        <span className="text-muted-foreground tabular-nums">{progress}</span>
        <span className="ml-auto font-medium tabular-nums">{pct}%</span>
      </div>
      <Meter label={g.name} fill={shareOf(g.saved, g.target_amount) ?? 0} valueText={progress} />
      <p className="text-muted-foreground text-xs">
        {g.monthly_needed === null
          ? 'Reached'
          : `Save ${money(g.monthly_needed)} a month to reach it by ${monthLabel(g.target_date.slice(0, 7))}`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {mode === 'withdraw' ? (
          <>
            <Input
              aria-label="Withdraw amount"
              inputMode="decimal"
              placeholder="0.00"
              className="h-8 w-28"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Button size="sm" onClick={() => void withdraw()}>Confirm withdrawal</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('idle')}>Cancel</Button>
          </>
        ) : mode === 'archive' ? (
          <>
            <Button size="sm" variant="destructive" onClick={() => void onArchive()}>Confirm archive</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('idle')}>Cancel</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" onClick={() => setMode('withdraw')}>Withdraw</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('archive')}>Archive</Button>
          </>
        )}
        {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
      </div>
    </li>
  )
}
