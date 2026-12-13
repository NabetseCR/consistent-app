import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { NewGoal } from '../data/goals-repo'
import { amountErrors } from '../amount-errors'
import { supportedCurrencies } from '../domain/currencies'
import { parseAmount } from '../domain/money'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

export function NewGoalForm({ onAdd }: { onAdd: (goal: NewGoal) => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name') ?? '').trim()
    const target_date = String(data.get('target_date') ?? '')
    if (!name) return setError('Enter a name.')
    const amount = parseAmount(String(data.get('target_amount') ?? ''), navigator.language)
    if (!amount.ok) return setError(amountErrors[amount.error])
    if (amount.value === '0.00') return setError('Enter an amount greater than 0.')
    if (!target_date) return setError('Pick a target date.')
    setBusy(true)
    try {
      await onAdd({ name, target_amount: amount.value, currency: String(data.get('currency')), target_date })
      form.reset()
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form aria-label="New goal" onSubmit={(e) => void submit(e)} noValidate className="flex flex-wrap items-center gap-2">
      <Input name="name" aria-label="Goal name" placeholder="Goal name" maxLength={80} className="h-8 w-40" />
      <Input name="target_amount" aria-label="Target amount" inputMode="decimal" placeholder="0.00" className="h-8 w-28" />
      <select name="currency" aria-label="Currency" className={selectClass}>
        {supportedCurrencies.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
        Target date
        <Input name="target_date" aria-label="Target date" type="date" className="h-8 w-40" />
      </label>
      <Button type="submit" size="sm" disabled={busy}>Add goal</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}
