import { useForm, useWatch } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Account } from '../data/accounts-repo'
import type { Category } from '../data/catalog-repo'
import type { NewRecurringItem, RecurringItem, RecurringKind } from '../data/recurring-repo'
import type { LinkTarget } from '../transactions/TransactionForm'
import type { Freq } from '../domain/recurrence'
import { amountInput, parseAmount } from '../domain/money'
import { amountErrors } from '../amount-errors'

export type RecurringOptions = { categories: Category[]; accounts: Account[]; debts: LinkTarget[]; goals: LinkTarget[] }

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'
const units: { value: Freq; label: string }[] = [
  { value: 'months', label: 'months' },
  { value: 'weeks', label: 'weeks' },
  { value: 'days', label: 'days' },
  { value: 'years', label: 'years' },
  { value: 'semimonthly', label: '15th and last day' },
]

// link is '' (none), 'debt:<id>' or 'goal:<id>', as in TransactionForm.
type Values = {
  kind: RecurringKind; name: string; amount: string; account_id: string; to_account_id: string; category_id: string; link: string
  every: string; freq: Freq; starts_on: string; ends_on: string
}

const kinds: { value: RecurringKind; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
]

/**
 * Adds a recurring item, or edits `initial` in place (Save / Cancel). Its
 * currency is the account's; links are offered only in that currency. A
 * transfer goes to another account and has no category.
 */
export function RecurringForm({ options, today, onSubmit, initial, onCancel }: {
  options: RecurringOptions
  today: string
  onSubmit: (item: NewRecurringItem) => Promise<void>
  initial?: RecurringItem
  onCancel?: () => void
}) {
  const locale = navigator.language
  // An edit keeps what the item already points to, even if it was archived since.
  const accounts = options.accounts.filter((a) => !a.archived_at || a.id === initial?.account_id || a.id === initial?.to_account_id)
  const fresh: Values = {
    kind: 'expense', name: '', amount: '', account_id: accounts[0]?.id ?? '', to_account_id: '', category_id: '', link: '',
    every: '1', freq: 'months', starts_on: today, ends_on: '',
  }
  const defaults: Values = initial
    ? {
        kind: initial.kind, name: initial.name, amount: amountInput(initial.amount, locale), account_id: initial.account_id,
        to_account_id: initial.to_account_id ?? '',
        category_id: initial.category_id ?? '',
        link: initial.debt_id ? `debt:${initial.debt_id}` : initial.goal_id ? `goal:${initial.goal_id}` : '',
        every: String(initial.every), freq: initial.freq, starts_on: initial.starts_on, ends_on: initial.ends_on ?? '',
      }
    : fresh
  const form = useForm<Values>({ defaultValues: defaults })
  const v = useWatch({ control: form.control })
  const account = accounts.find((a) => a.id === v.account_id)
  const categories = options.categories.filter((c) => c.kind === v.kind && (!c.archived_at || c.id === initial?.category_id))
  // The database keeps a debt or goal in its own currency, so only matching ones can be linked.
  const debts = options.debts.filter((d) => d.currency === account?.currency)
  const goals = options.goals.filter((g) => g.currency === account?.currency)
  const { errors, isSubmitting } = form.formState
  const error = Object.values(errors)[0]?.message

  const submit = form.handleSubmit(async (values) => {
    if (!values.name.trim()) return form.setError('name', { message: 'Enter a name.' })
    const amount = parseAmount(values.amount, locale)
    if (!amount.ok) return form.setError('amount', { message: amountErrors[amount.error] })
    if (amount.value === '0.00') return form.setError('amount', { message: 'Enter an amount greater than 0.' })
    const transfer = values.kind === 'transfer'
    if (transfer && !values.to_account_id) return form.setError('to_account_id', { message: 'Pick where the money goes.' })
    if (transfer && values.to_account_id === values.account_id) return form.setError('to_account_id', { message: 'Pick two different accounts.' })
    if (!transfer && !values.category_id) return form.setError('category_id', { message: 'Pick a category.' })
    const every = values.freq === 'semimonthly' ? 1 : Number(values.every)
    if (!Number.isInteger(every) || every < 1 || every > 366) return form.setError('every', { message: 'Repeat every 1 to 366.' })
    if (!values.starts_on) return form.setError('starts_on', { message: 'Pick the first date.' })
    if (values.ends_on && values.ends_on < values.starts_on) return form.setError('ends_on', { message: 'The end date is before the start.' })
    if (!account) return form.setError('account_id', { message: 'Pick an account.' })
    const [linkType, linkId = null] = values.link.split(':')
    try {
      await onSubmit({
        name: values.name.trim(), kind: values.kind, amount: amount.value, currency: account.currency,
        account_id: account.id, to_account_id: transfer ? values.to_account_id : null, category_id: transfer ? null : values.category_id,
        debt_id: linkType === 'debt' ? linkId : null, goal_id: linkType === 'goal' ? linkId : null,
        freq: values.freq, every, starts_on: values.starts_on, ends_on: values.ends_on || null,
      })
      if (!initial) form.reset({ ...fresh, kind: values.kind, account_id: values.account_id })
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form aria-label={initial ? `Edit ${initial.name}` : 'New recurring item'} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Type</legend>
        {kinds.map((k) => (
          <label key={k.value} className="flex items-center gap-1.5">
            <input
              type="radio"
              value={k.value}
              {...form.register('kind', {
                onChange: () => {
                  form.setValue('category_id', '')
                  form.setValue('to_account_id', '')
                  form.setValue('link', '')
                },
              })}
            />
            {k.label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Name" placeholder="Name, like Rent" maxLength={80} className="h-8 w-44" {...form.register('name')} />
        <Input aria-label="Amount" inputMode="decimal" placeholder="0.00" className="h-8 w-32" {...form.register('amount')} />
        {account && <span className="text-muted-foreground text-sm">{account.currency} from {account.name}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Account" className={selectClass} {...form.register('account_id', { onChange: () => form.setValue('link', '') })}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {v.kind === 'transfer' ? (
          <>
            <span aria-hidden="true">→</span>
            <select aria-label="To" className={selectClass} {...form.register('to_account_id')}>
              <option value="">Choose…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </>
        ) : (
          <select aria-label="Category" className={selectClass} {...form.register('category_id')}>
            <option value="">Choose…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {v.kind === 'expense' && (debts.length > 0 || goals.length > 0) && (
          <select aria-label="Link" className={selectClass} {...form.register('link')}>
            <option value="">Not linked</option>
            {debts.map((d) => <option key={d.id} value={`debt:${d.id}`}>Pays {d.name}</option>)}
            {goals.map((g) => <option key={g.id} value={`goal:${g.id}`}>Funds {g.name}</option>)}
          </select>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Every</span>
        {v.freq !== 'semimonthly' && (
          <Input aria-label="Every" inputMode="numeric" className="h-8 w-14" {...form.register('every')} />
        )}
        <select aria-label="Repeats" className={selectClass} {...form.register('freq')}>
          {units.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Starts
          <Input aria-label="Starts" type="date" className="h-8 w-40" {...form.register('starts_on')} />
        </label>
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Ends
          <Input aria-label="Ends (optional)" type="date" className="h-8 w-40" {...form.register('ends_on')} />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={isSubmitting}>{initial ? 'Save' : 'Add'}</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
