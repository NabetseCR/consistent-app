import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Account } from '../data/accounts-repo'

const SINPE = 'sinpe'
/** "••1234, SINPE Móvil" */
export const bankCodesText = (codes: string[]) =>
  [...codes.filter((c) => c !== SINPE).map((c) => `••${c}`), ...(codes.includes(SINPE) ? ['SINPE Móvil'] : [])].join(', ')

/** Which bank emails belong to an account: the last 4 digits of its cards and of the account itself. */
export function BankCodesForm({ account, codes, onSave, onCancel }: {
  account: Account
  codes: string[]
  onSave: (codes: string[]) => Promise<void>
  onCancel: () => void
}) {
  const form = useForm({ defaultValues: { digits: codes.filter((c) => c !== SINPE).join(', '), sinpe: codes.includes(SINPE) } })
  const { errors, isSubmitting } = form.formState
  const error = errors.digits?.message ?? errors.root?.message
  const submit = form.handleSubmit(async (v) => {
    const digits = [...new Set(v.digits.split(/[\s,]+/).filter(Boolean))]
    if (!digits.every((d) => /^\d{4}$/.test(d))) return form.setError('digits', { message: 'Enter only the last 4 digits, like 1234.' })
    try {
      await onSave([...digits, ...(v.sinpe ? [SINPE] : [])])
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })
  return (
    <form aria-label={`Bank emails of ${account.name}`} onSubmit={(e) => void submit(e)} className="flex w-full flex-col gap-2" noValidate>
      <p className="text-sm font-medium">{account.name}</p>
      <p className="text-muted-foreground text-xs">
        The last 4 digits of its cards and of the account number, separated by commas. Bank emails with them are logged here.
      </p>
      <Input aria-label="Last 4 digits" placeholder="1234, 5678" autoComplete="off" className="h-8 max-w-48" {...form.register('digits')} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" {...form.register('sinpe')} />
        Received SINPE Móvil arrives here
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={isSubmitting}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
