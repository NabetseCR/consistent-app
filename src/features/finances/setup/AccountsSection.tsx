import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { AccountsRepo } from '../data/accounts-repo'
import { financeKeys } from '../data/query-keys'
import { accountKindLabel, accountKinds, supportedCurrencies } from '../domain/currencies'
import { NameForm } from './NameForm'

const accountsKey = financeKeys.accounts
const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

export function AccountsSection({ repo }: { repo: AccountsRepo }) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: accountsKey, queryFn: () => repo.load() })
  const [renaming, setRenaming] = useState<string | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: accountsKey })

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
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  {renaming === a.id ? (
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
                      <span className="ml-auto flex gap-1">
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
            <AddAccountForm onAdd={async (input) => {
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
  currency: z.enum(supportedCurrencies),
  kind: z.enum(accountKinds),
})

function AddAccountForm({ onAdd }: { onAdd: (input: z.output<typeof schema>) => Promise<void> }) {
  const defaultValues: z.input<typeof schema> = { name: '', currency: 'USD', kind: 'checking' }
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
        {supportedCurrencies.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <select aria-label="Type" className={selectClass} {...form.register('kind')}>
        {accountKinds.map((k) => <option key={k} value={k}>{accountKindLabel(k)}</option>)}
      </select>
      <Button type="submit" size="sm" disabled={isSubmitting}>Add account</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}
