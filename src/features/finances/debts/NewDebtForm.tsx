import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { DebtKind, NewDebt } from '../data/debts-repo'
import { amountErrors } from '../amount-errors'
import { supportedCurrencies } from '../domain/currencies'
import { parseAmount } from '../domain/money'
import { debtKindLabel } from './DebtRow'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

/** Parse a positive amount; the label prefixes the message so the user knows which field. */
function positive(input: string, label: string): { ok: true; value: string } | { ok: false; message: string } {
  const parsed = parseAmount(input, navigator.language)
  if (!parsed.ok) {
    const why = parsed.error === 'negative' ? 'Amounts are positive.' : amountErrors[parsed.error]
    return { ok: false, message: `${label}: ${why}` }
  }
  if (parsed.value === '0.00') return { ok: false, message: `${label}: Enter an amount greater than 0.` }
  return parsed
}

export function NewDebtForm({ onAdd }: { onAdd: (debt: NewDebt) => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const field = (key: string) => String(data.get(key) ?? '').trim()
    if (!field('name')) return setError('Enter a name.')
    const balance = positive(field('starting_balance'), 'Balance')
    if (!balance.ok) return setError(balance.message)
    let installment: string | null = null
    if (field('installment_amount')) {
      const parsed = positive(field('installment_amount'), 'Installment')
      if (!parsed.ok) return setError(parsed.message)
      installment = parsed.value
    }
    if (!field('starts_on')) return setError('Pick the date the debt started.')
    setBusy(true)
    try {
      await onAdd({
        name: field('name'), kind: field('kind') as DebtKind, starting_balance: balance.value, currency: field('currency'),
        starts_on: field('starts_on'), installment_amount: installment,
      })
      form.reset()
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form aria-label="New debt" onSubmit={(e) => void submit(e)} noValidate className="flex flex-wrap items-center gap-2">
      <Input name="name" aria-label="Debt name" placeholder="Debt name" maxLength={80} className="h-8 w-40" />
      <select name="kind" aria-label="Type" className={selectClass}>
        {Object.entries(debtKindLabel).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
      </select>
      <Input name="starting_balance" aria-label="Balance" inputMode="decimal" placeholder="Balance" className="h-8 w-28" />
      <select name="currency" aria-label="Currency" className={selectClass}>
        {supportedCurrencies.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
        Since
        <Input name="starts_on" aria-label="Since" type="date" className="h-8 w-40" />
      </label>
      <Input
        name="installment_amount"
        aria-label="Monthly installment (optional)"
        inputMode="decimal"
        placeholder="Installment (optional)"
        className="h-8 w-44"
      />
      <Button type="submit" size="sm" disabled={busy}>Add debt</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}
