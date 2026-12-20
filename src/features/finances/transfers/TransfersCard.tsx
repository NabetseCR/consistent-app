import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { Account } from '../data/accounts-repo'
import type { FxRate } from '../data/rates-repo'
import type { NewTransfer, Transfer } from '../data/transfers-repo'
import { rateFor } from '../domain/ledger'
import { amountInput, formatMoney, parseAmount } from '../domain/money'
import { amountErrors } from '../amount-errors'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

type Props = {
  accounts: Account[]
  transfers: Transfer[]
  rates: FxRate[]
  base: string
  today: string
  onAdd: (t: NewTransfer) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

/** The month's transfers between accounts, and a form to move money. Presentational. */
export function TransfersCard({ accounts, transfers, rates, base, today, onAdd, onDelete }: Props) {
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const active = accounts.filter((a) => !a.archived_at)
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Account'
  const locale = navigator.language

  return (
    <Card role="region" aria-labelledby="transfers-heading">
      <CardHeader className="flex flex-row items-baseline justify-between gap-2">
        <h3 id="transfers-heading" className="font-semibold">Transfers</h3>
        {active.length >= 2 && !adding && (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>New transfer</Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {active.length < 2 && (
          <p className="text-muted-foreground text-sm">Add a second account in Setup to move money between accounts.</p>
        )}
        {adding && (
          <TransferForm
            accounts={active}
            rates={rates}
            base={base}
            today={today}
            onCancel={() => setAdding(false)}
            onSubmit={async (t) => {
              await onAdd(t)
              setAdding(false)
            }}
          />
        )}
        {transfers.length === 0 ? (
          <p className="text-muted-foreground text-sm">No transfers this month.</p>
        ) : (
          <ul aria-label="Transfers this month" className="flex flex-col divide-y">
            {transfers.map((t) => {
              const to = accounts.find((a) => a.id === t.to_account_id)
              return (
                <li key={t.id} aria-label={`${nameOf(t.account_id)} to ${nameOf(t.to_account_id)}`} className="flex flex-col gap-1 py-2 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="font-medium">{nameOf(t.account_id)} → {nameOf(t.to_account_id)}</span>
                    <span className="tabular-nums">
                      {formatMoney(t.amount, t.currency, locale)}
                      {to && to.currency !== t.currency && ` → ${formatMoney(t.to_amount, to.currency, locale)}`}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-xs">{[t.occurred_on, t.note].filter(Boolean).join(' · ')}</p>
                  <div className="-ml-2 flex items-center gap-1">
                    {confirming === t.id ? (
                      <>
                        <Button size="sm" variant="destructive" onClick={() => void onDelete(t.id)}>Confirm delete</Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(t.id)}>Delete</Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

type Values = { from: string; to: string; amount: string; arrived: string; occurred_on: string; note: string }

/** What a recurring transfer prefills; what arrived is always typed. */
export type TransferDraft = Pick<NewTransfer, 'amount' | 'account_id' | 'to_account_id' | 'occurred_on'>

/**
 * Moves money between two accounts. With `draft` it is prefilled from a
 * recurring transfer and labelled `label`, with a Record button.
 */
export function TransferForm({ accounts, rates, base, today, onSubmit, onCancel, draft, label }: {
  accounts: Account[]
  rates: FxRate[]
  base: string
  today: string
  onSubmit: (t: NewTransfer) => Promise<void>
  onCancel: () => void
  draft?: TransferDraft
  label?: string
}) {
  const locale = navigator.language
  const form = useForm<Values>({
    defaultValues: draft
      ? { from: draft.account_id, to: draft.to_account_id, amount: amountInput(draft.amount, locale), arrived: '', occurred_on: draft.occurred_on, note: '' }
      : { from: accounts[0]?.id ?? '', to: '', amount: '', arrived: '', occurred_on: today, note: '' },
  })
  const v = useWatch({ control: form.control })
  const from = accounts.find((a) => a.id === v.from)
  const to = accounts.find((a) => a.id === v.to)
  const crosses = !!from && !!to && from.currency !== to.currency
  const { errors, isSubmitting } = form.formState
  const error = Object.values(errors)[0]?.message

  const submit = form.handleSubmit(async (values) => {
    if (!from || !to) return form.setError('to', { message: 'Pick where the money goes.' })
    if (from.id === to.id) return form.setError('to', { message: 'Pick two different accounts.' })
    const amount = parseAmount(values.amount, locale)
    if (!amount.ok) return form.setError('amount', { message: amountErrors[amount.error] })
    if (amount.value === '0.00') return form.setError('amount', { message: 'Enter an amount greater than 0.' })
    let arrived = amount.value
    if (crosses) {
      if (!values.arrived.trim()) return form.setError('arrived', { message: 'Enter the amount that arrived.' })
      const parsed = parseAmount(values.arrived, locale)
      if (!parsed.ok) return form.setError('arrived', { message: amountErrors[parsed.error] })
      if (parsed.value === '0.00') return form.setError('arrived', { message: 'Enter an amount greater than 0.' })
      arrived = parsed.value
    }
    if (!values.occurred_on) return form.setError('occurred_on', { message: 'Pick a date.' })
    try {
      await onSubmit({
        occurred_on: values.occurred_on, amount: amount.value, currency: from.currency, to_amount: arrived,
        fx_quote: rateFor(rates, from.currency, values.occurred_on, base)?.quote ?? '1',
        account_id: from.id, to_account_id: to.id, note: values.note.trim() || null,
      })
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form aria-label={label ?? 'New transfer'} onSubmit={(e) => void submit(e)} className="bg-muted/40 flex flex-col gap-3 rounded-lg border p-3" noValidate>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="From" className={selectClass} {...form.register('from')}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <span aria-hidden="true">→</span>
        <select aria-label="To" className={selectClass} {...form.register('to')}>
          <option value="">Choose…</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Amount" inputMode="decimal" placeholder="0.00" className="h-8 w-32" {...form.register('amount')} />
        {from && <span className="text-muted-foreground text-sm">{from.currency} from {from.name}</span>}
      </div>
      {crosses && to && (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Arrived" inputMode="decimal" placeholder="0.00" className="h-8 w-32" {...form.register('arrived')} />
          <span className="text-muted-foreground text-sm">{to.currency} in {to.name}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Date" type="date" className="h-8 w-40" {...form.register('occurred_on')} />
        <Input aria-label="Note" placeholder="Note (optional)" maxLength={500} className="h-8 max-w-64" {...form.register('note')} />
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={isSubmitting}>{draft ? 'Record' : 'Save transfer'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
