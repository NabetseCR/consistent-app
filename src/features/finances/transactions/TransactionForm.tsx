import { useForm, useWatch } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Account } from '../data/accounts-repo'
import type { Category } from '../data/catalog-repo'
import type { FxRate } from '../data/rates-repo'
import type { NewTransaction, Transaction, TxKind } from '../data/transactions-repo'
import type { TripOption } from '../data/trip-options'
import { currencyChoices } from '../domain/currencies'
import { rateFor } from '../domain/ledger'
import { amountInput, parseAmount, parseQuote } from '../domain/money'
import { amountErrors } from '../amount-errors'

/** A debt or goal an expense can pay down or fund. Its currency is the expense's currency. */
export type LinkTarget = { id: string; name: string; currency: string }
export type FormOptions = {
  base: string
  categories: Category[]
  accounts: Account[]
  rates: FxRate[]
  debts: LinkTarget[]
  goals: LinkTarget[]
  trips: TripOption[]
}

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const quoteFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })

// link is '' (none), 'debt:<id>' or 'goal:<id>'.
type Values = {
  kind: TxKind; amount: string; currency: string; occurred_on: string; category_id: string; account_id: string; link: string; trip_id: string; quote: string; note: string
}

const linkOf = (t: Transaction) => (t.debt_id ? `debt:${t.debt_id}` : t.goal_id ? `goal:${t.goal_id}` : '')

/** What a new transaction starts from, such as a recurring item's due date. */
export type Draft = Pick<NewTransaction, 'kind' | 'amount' | 'currency' | 'occurred_on' | 'category_id' | 'account_id' | 'debt_id' | 'goal_id'> & { note?: string | null }

/**
 * Logs a new transaction, or edits `initial` in place (Save / Cancel).
 * With `draft` it logs one prefilled from it, labelled `label`, and gets the
 * rate for its date as any new transaction does.
 * An edit keeps the rate the transaction was logged with until the currency
 * or date changes or another rate is typed: fixing a note never re-prices it.
 */
export function TransactionForm({ options, today, onSubmit, initial, draft, label, onCancel }: {
  options: FormOptions
  today: string
  onSubmit: (tx: NewTransaction) => Promise<void>
  initial?: Transaction
  draft?: Draft
  label?: string
  onCancel?: () => void
}) {
  const locale = navigator.language
  const defaults: Values = initial
    ? {
        kind: initial.kind, amount: amountInput(initial.amount, locale), currency: initial.currency, occurred_on: initial.occurred_on,
        category_id: initial.category_id, account_id: initial.account_id ?? '', link: linkOf(initial), trip_id: initial.trip_id ?? '', quote: '', note: initial.note ?? '',
      }
    : draft
      ? {
          kind: draft.kind, amount: amountInput(draft.amount, locale), currency: draft.currency, occurred_on: draft.occurred_on,
          category_id: draft.category_id, account_id: draft.account_id ?? '',
          link: draft.debt_id ? `debt:${draft.debt_id}` : draft.goal_id ? `goal:${draft.goal_id}` : '', trip_id: '', quote: '', note: draft.note ?? '',
        }
      : { kind: 'expense', amount: '', currency: options.base, occurred_on: today, category_id: '', account_id: '', link: '', trip_id: '', quote: '', note: '' }
  const form = useForm<Values>({ defaultValues: defaults })
  const v = useWatch({ control: form.control })
  const account = options.accounts.find((a) => a.id === v.account_id)
  const [linkType, linkId] = (v.link ?? '').split(':')
  const target = (linkType === 'debt' ? options.debts : linkType === 'goal' ? options.goals : []).find((t) => t.id === linkId)
  // The debt's or goal's currency wins: the database rejects a linked row in any other.
  const currency = target?.currency ?? account?.currency ?? v.currency ?? options.base
  const keptRate = initial && currency === initial.currency && v.occurred_on === initial.occurred_on ? initial.fx_quote : null
  const prefill = keptRate
    ? { quote: keptRate, valid_from: null }
    : rateFor(options.rates, currency, v.occurred_on ?? today, options.base)
  // An edit keeps what the row already points to, even if it was archived since.
  const kept = initial ?? draft
  const categories = options.categories.filter((c) => c.kind === v.kind && (!c.archived_at || c.id === kept?.category_id))
  const accounts = options.accounts.filter((a) => !a.archived_at || a.id === kept?.account_id)
  const currencies = [...new Set([...currencyChoices(options.base, options.rates), ...(kept ? [kept.currency] : [])])]
  const { errors, isSubmitting } = form.formState
  const error = Object.values(errors)[0]?.message

  const submit = form.handleSubmit(async (values) => {
    const amount = parseAmount(values.amount, locale)
    if (!amount.ok) return form.setError('amount', { message: amountErrors[amount.error] })
    if (amount.value === '0.00') return form.setError('amount', { message: 'Enter an amount greater than 0.' })
    if (!values.category_id) return form.setError('category_id', { message: 'Pick a category.' })
    if (target && account && account.currency !== target.currency) {
      return form.setError('account_id', {
        message: `${target.name} is in ${target.currency}, but ${account.name} is in ${account.currency}. Pick another account or none.`,
      })
    }
    let rate = prefill?.quote
    if (currency !== options.base && values.quote.trim()) {
      try {
        rate = parseQuote(values.quote)
      } catch {
        return form.setError('quote', { message: 'Enter a rate greater than 0, like 520 or 58.5.' })
      }
    }
    if (!rate) return form.setError('quote', { message: `No ${currency} rate yet. Enter one: 1 ${options.base} = ? ${currency}.` })
    try {
      await onSubmit({
        kind: values.kind, occurred_on: values.occurred_on, amount: amount.value, currency, fx_quote: rate,
        category_id: values.category_id, account_id: values.account_id || null, note: values.note.trim() || null,
        debt_id: linkType === 'debt' && target ? target.id : null,
        goal_id: linkType === 'goal' && target ? target.id : null,
        trip_id: values.trip_id || null,
      })
      if (!initial && !draft) form.reset({ ...defaults, kind: values.kind, occurred_on: values.occurred_on, account_id: values.account_id, currency: values.currency })
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form aria-label={label ?? (initial ? 'Edit transaction' : 'Log a transaction')} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Type</legend>
        {(['expense', 'income'] as const).map((k) => (
          <label key={k} className="flex items-center gap-1.5">
            <input
              type="radio"
              value={k}
              {...form.register('kind', {
                onChange: () => {
                  form.setValue('category_id', '')
                  form.setValue('link', '')
                },
              })}
            />
            {k === 'expense' ? 'Expense' : 'Income'}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Amount" inputMode="decimal" placeholder="0.00" className="h-8 w-32" {...form.register('amount')} />
        {target ? (
          <span className="text-muted-foreground text-sm">{target.currency} for {target.name}</span>
        ) : account ? (
          <span className="text-muted-foreground text-sm">{account.currency} from {account.name}</span>
        ) : (
          <select aria-label="Currency" className={selectClass} {...form.register('currency')}>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <Input aria-label="Date" type="date" className="h-8 w-40" {...form.register('occurred_on')} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Category" className={selectClass} {...form.register('category_id')}>
          <option value="">Choose…</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Account" className={selectClass} {...form.register('account_id')}>
          <option value="">No account</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {v.kind === 'expense' && (options.debts.length > 0 || options.goals.length > 0) && (
          <select aria-label="Link" className={selectClass} {...form.register('link')}>
            <option value="">Not linked</option>
            {options.debts.map((d) => <option key={d.id} value={`debt:${d.id}`}>Pays {d.name}</option>)}
            {options.goals.map((g) => <option key={g.id} value={`goal:${g.id}`}>Funds {g.name}</option>)}
          </select>
        )}
        {options.trips.length > 0 && (
          <select aria-label="Trip" className={selectClass} {...form.register('trip_id')}>
            <option value="">No trip</option>
            {options.trips.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        <Input aria-label="Note" placeholder="Note (optional)" maxLength={500} className="h-8 max-w-64" {...form.register('note')} />
      </div>
      {currency !== options.base && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>1 {options.base} =</span>
          <Input aria-label="Rate" inputMode="decimal" className="h-8 w-24" placeholder={prefill ? undefined : '520'} {...form.register('quote')} />
          <span>{currency}</span>
          {keptRate && (
            <span className="text-muted-foreground">
              Keeps the rate it was logged with: 1 {options.base} ≈ {quoteFormat.format(keptRate as Intl.StringNumericLiteral)} {currency}, unless you enter another rate.
            </span>
          )}
          {prefill?.valid_from && (
            <span className="text-muted-foreground">
              Uses 1 {options.base} ≈ {quoteFormat.format(prefill.quote as Intl.StringNumericLiteral)} {currency} from {prefill.valid_from} unless you enter another rate.
            </span>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={isSubmitting}>{initial ? 'Save' : draft ? 'Record' : 'Log'}</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
