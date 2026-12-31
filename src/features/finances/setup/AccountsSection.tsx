import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { Account, AccountBalance, AccountsRepo } from '../data/accounts-repo'
import type { BankRepo } from '../data/bank-repo'
import type { RatesRepo } from '../data/rates-repo'
import { financeKeys } from '../data/query-keys'
import { accountKindLabel, accountKinds, currencyChoices, supportedCurrencies } from '../domain/currencies'
import { amountInput, formatMoney, parseAmount } from '../domain/money'
import { amountErrors } from '../amount-errors'
import { BankCodesForm, bankCodesText } from './BankCodesForm'
import { NameForm } from './NameForm'

const accountsKey = financeKeys.accounts
const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

export function AccountsSection({ repo, rates, bank }: {
  repo: AccountsRepo
  rates: RatesRepo
  /** When given, each account can say which bank emails belong to it. */
  bank?: BankRepo
}) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: accountsKey, queryFn: () => repo.load() })
  // Same key as the Exchange rates section: adding a rate there adds it here.
  const fx = useQuery({ queryKey: financeKeys.rates, queryFn: () => rates.load() })
  const currencies = fx.data ? currencyChoices(fx.data.baseCurrency, fx.data.rates) : [...supportedCurrencies]
  const balances = useQuery({ queryKey: financeKeys.balances, queryFn: () => repo.balances() })
  const cards = useQuery({ queryKey: financeKeys.bankCards, queryFn: () => bank?.cards() ?? Promise.resolve([]), enabled: !!bank })
  const codesOf = (id: string) => (cards.data ?? []).filter((c) => c.account_id === id).map((c) => c.last4)
  const [coding, setCoding] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  // Invalidating accounts also refreshes balances, which sit under its key.
  const refresh = () => queryClient.invalidateQueries({ queryKey: accountsKey })
  const balanceOf = (id: string) => balances.data?.find((b) => b.account_id === id)

  return (
    <Card role="region" aria-labelledby="accounts-heading">
      <CardHeader>
        <h3 id="accounts-heading" className="font-semibold">Accounts</h3>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {query.isPending && <p aria-busy="true">Loading accounts…</p>}
        {query.isError && <p role="alert">Could not load your accounts.</p>}
        {query.data && (
          <>
            {query.data.accounts.length === 0 && <p className="text-muted-foreground text-sm">No accounts yet.</p>}
            <ul className="flex flex-col divide-y">
              {query.data.accounts.map((a) => (
                <li key={a.id} aria-label={a.name} className="flex flex-wrap items-center gap-2 py-1.5">
                  {opening === a.id && balanceOf(a.id) ? (
                    <OpeningForm account={a} current={balanceOf(a.id)!} onCancel={() => setOpening(null)}
                      onSave={async (o) => {
                        await repo.setOpening(a.id, o)
                        setOpening(null)
                        await refresh()
                      }} />
                  ) : bank && coding === a.id ? (
                    <BankCodesForm account={a} codes={codesOf(a.id)} onCancel={() => setCoding(null)}
                      onSave={async (codes) => {
                        await bank.setCards(query.data.bookId, a, codes)
                        setCoding(null)
                        await refresh()
                      }} />
                  ) : renaming === a.id ? (
                    <NameForm label={`New name for ${a.name}`} submitLabel="Save" defaultValue={a.name} onCancel={() => setRenaming(null)}
                      onSubmit={async (name) => {
                        await repo.update(a.id, { name })
                        setRenaming(null)
                        await refresh()
                      }} />
                  ) : (
                    <>
                      <span className={a.archived_at ? 'text-muted-foreground line-through' : ''}>{a.name}</span>
                      <span className="text-muted-foreground text-sm">{accountKindLabel(a.kind)} · {a.currency}</span>
                      {balanceOf(a.id) && <BalanceText account={a} balance={balanceOf(a.id)!.balance} />}
                      {codesOf(a.id).length > 0 && (
                        <span className="text-muted-foreground w-full text-xs">Bank emails: {bankCodesText(codesOf(a.id))}</span>
                      )}
                      <span className="ml-auto flex flex-wrap gap-1">
                        {bank && cards.data && !a.archived_at && (
                          <Button size="sm" variant="ghost" aria-label={`Bank emails of ${a.name}`} onClick={() => setCoding(a.id)}>Bank emails</Button>
                        )}
                        {balanceOf(a.id) && (
                          <Button size="sm" variant="ghost" aria-label={`Set balance of ${a.name}`} onClick={() => setOpening(a.id)}>Set balance</Button>
                        )}
                        <Button size="sm" variant="ghost" aria-label={`Rename ${a.name}`} onClick={() => setRenaming(a.id)}>Rename</Button>
                        <Button size="sm" variant="ghost" aria-label={`${a.archived_at ? 'Restore' : 'Archive'} ${a.name}`}
                          onClick={() => void repo.update(a.id, { archived_at: a.archived_at ? null : new Date().toISOString() }).then(refresh)}>
                          {a.archived_at ? 'Restore' : 'Archive'}
                        </Button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <AddAccountForm currencies={currencies} onAdd={async (input) => {
              await repo.add(query.data.bookId, input)
              await refresh()
            }} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use 80 characters or fewer.'),
  currency: z.string().regex(/^[A-Z]{3}$/),
  kind: z.enum(accountKinds),
})

type AddProps = { currencies: string[]; onAdd: (input: z.output<typeof schema>) => Promise<void> }

function AddAccountForm({ currencies, onAdd }: AddProps) {
  const defaultValues: z.input<typeof schema> = { name: '', currency: currencies[0] ?? 'USD', kind: 'checking' }
  const form = useForm({ resolver: zodResolver(schema), defaultValues })
  const { errors, isSubmitting } = form.formState
  const error = errors.name?.message ?? errors.root?.message
  const submit = form.handleSubmit(async (input) => {
    try {
      await onAdd(input)
      form.reset()
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2" noValidate>
      <Input aria-label="Account name" placeholder="Account name" className="h-8 max-w-48" {...form.register('name')} />
      <select aria-label="Currency" className={selectClass} {...form.register('currency')}>
        {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <select aria-label="Type" className={selectClass} {...form.register('kind')}>
        {accountKinds.map((k) => <option key={k} value={k}>{accountKindLabel(k)}</option>)}
      </select>
      <Button type="submit" size="sm" disabled={isSubmitting}>Add account</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}

/** "Balance CRC 380,000.00", or "Owes CRC 35,000.00" for a credit card below zero. */
function BalanceText({ account, balance }: { account: Account; balance: string }) {
  const owes = account.kind === 'credit' && balance.startsWith('-')
  const money = formatMoney(owes ? balance.slice(1) : balance, account.currency, navigator.language)
  return (
    <span className={`w-full text-sm tabular-nums ${owes ? 'text-destructive' : ''}`}>
      {owes ? `Owes ${money}` : `Balance ${money}`}
    </span>
  )
}

/**
 * The balance the bank shows on a date. Movements from that date on are added
 * to it; earlier ones are already part of it. A credit card takes what it owes.
 */
function OpeningForm({ account, current, onSave, onCancel }: {
  account: Account
  current: AccountBalance
  onSave: (o: { opening_balance: string; opening_on: string }) => Promise<void>
  onCancel: () => void
}) {
  const locale = navigator.language
  const credit = account.kind === 'credit'
  const shown = credit ? current.opening_balance.replace(/^-/, '') : current.opening_balance
  const form = useForm({ defaultValues: { amount: amountInput(shown, locale), on: current.opening_on } })
  const { errors, isSubmitting } = form.formState
  const error = errors.amount?.message ?? errors.on?.message ?? errors.root?.message
  const submit = form.handleSubmit(async (v) => {
    const amount = parseAmount(v.amount, locale)
    if (!amount.ok) return form.setError('amount', { message: amountErrors[amount.error] })
    if (!v.on) return form.setError('on', { message: 'Pick the date of that balance.' })
    try {
      await onSave({ opening_balance: credit && amount.value !== '0.00' ? `-${amount.value}` : amount.value, opening_on: v.on })
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })
  return (
    <form aria-label={`Balance of ${account.name}`} onSubmit={(e) => void submit(e)} className="flex w-full flex-col gap-2" noValidate>
      <p className="text-sm font-medium">{account.name}</p>
      <p className="text-muted-foreground text-xs">
        {credit ? 'What the card owed' : 'The balance your bank showed'} on a date. Movements from that date on are added to it.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label={credit ? 'Amount owed' : 'Balance'} inputMode="decimal" className="h-8 w-32" {...form.register('amount')} />
        <span className="text-muted-foreground text-sm">{account.currency}</span>
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          On
          <Input aria-label="On" type="date" className="h-8 w-40" {...form.register('on')} />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={isSubmitting}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
