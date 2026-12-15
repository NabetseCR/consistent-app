import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { PackingRepo, PackingTemplate } from '../data/packing-repo'
import { tripKeys } from '../data/query-keys'

type Props = { repo: PackingRepo; bookId: string; tripId: string }

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

/** Container: the trip's packing list, plus copying and saving templates. */
export function PackingSection({ repo, bookId, tripId }: Props) {
  const queryClient = useQueryClient()
  const key = tripKeys.packing(tripId)
  const query = useQuery({ queryKey: key, queryFn: () => repo.load(tripId) })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  /** Runs a write, refreshes, and reports its message; returns false when it failed. */
  async function run(write: () => Promise<string | null | void>) {
    setError(null)
    setNotice(null)
    try {
      const message = await write()
      if (message) setNotice(message)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      // Also after a failure: it rolls back an optimistic check-off.
      await queryClient.invalidateQueries({ queryKey: key })
    }
  }

  /** Optimistic: the box flips at once; a failed save rolls back with the refetch in run. */
  async function togglePacked(itemId: string, value: boolean) {
    await queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData<Awaited<ReturnType<PackingRepo['load']>>>(key, (old) =>
      old && { ...old, items: old.items.map((i) => (i.id === itemId ? { ...i, packed: value } : i)) },
    )
    await run(() => repo.setPacked(itemId, value))
  }

  const items = query.data?.items ?? []
  const packed = items.filter((i) => i.packed).length

  return (
    <Card role="region" aria-labelledby="packing-heading">
      <CardHeader>
        <h3 id="packing-heading" className="font-semibold">Packing</h3>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {query.isPending && <p aria-busy="true">Loading packing list…</p>}
        {query.isError && <p role="alert">Could not load the packing list.</p>}
        {query.data && (
          <>
            {items.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nothing on the packing list yet.</p>
            ) : (
              <>
                <p className="text-muted-foreground text-sm tabular-nums">
                  {packed} of {items.length} packed
                </p>
                <ul aria-label="Packing list" className="flex flex-col divide-y">
                  {items.map((item) => (
                    <li key={item.id} className="flex items-center gap-2 py-1.5 text-sm">
                      <label className="flex flex-1 items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={item.packed}
                          onChange={(e) => void togglePacked(item.id, e.currentTarget.checked)}
                        />
                        <span className={item.packed ? 'text-muted-foreground line-through' : undefined}>{item.name}</span>
                      </label>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => void run(() => repo.removeItem(item.id))}
                      >
                        ✕
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
            {notice && <p role="status" className="text-sm">{notice}</p>}
            <NameForm
              label="Add to packing list"
              field="Item"
              placeholder="Passport"
              button="Add"
              empty="Name the item."
              onSubmit={(name) => run(() => repo.addItem(bookId, tripId, name))}
              onError={setError}
            />
            {query.data.templates.length > 0 && (
              <CopyTemplateForm
                templates={query.data.templates}
                onCopy={(template) =>
                  run(async () => {
                    const added = await repo.copyTemplate(tripId, template.id)
                    if (added === 0) return `Everything in ${template.name} is already on the list.`
                    return `Added ${added} ${added === 1 ? 'item' : 'items'} from ${template.name}.`
                  })
                }
              />
            )}
            {items.length > 0 && (
              <NameForm
                label="Save as template"
                field="Template name"
                placeholder="Beach"
                button="Save"
                empty="Name the template."
                onSubmit={(name) =>
                  run(async () => {
                    await repo.saveAsTemplate(bookId, name, items.map((i) => i.name))
                    return `Saved “${name}” as a template.`
                  })
                }
                onError={setError}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

type NameFormProps = {
  label: string
  field: string
  placeholder: string
  button: string
  empty: string
  onSubmit: (name: string) => Promise<boolean>
  onError: (message: string) => void
}

/** One trimmed name, required; the field clears once it is saved. */
function NameForm({ label, field, placeholder, button, empty, onSubmit, onError }: NameFormProps) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = value.trim()
    if (!name) return onError(empty)
    setBusy(true)
    if (await onSubmit(name)) setValue('')
    setBusy(false)
  }
  return (
    <form aria-label={label} className="flex flex-wrap items-center gap-2" noValidate onSubmit={(e) => void submit(e)}>
      <Input
        aria-label={field}
        placeholder={placeholder}
        maxLength={120}
        className="h-8 max-w-56"
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
      />
      <Button type="submit" size="sm" variant={button === 'Add' ? 'default' : 'outline'} disabled={busy}>
        {button}
      </Button>
    </form>
  )
}

function CopyTemplateForm({ templates, onCopy }: { templates: PackingTemplate[]; onCopy: (t: PackingTemplate) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const id = String(new FormData(e.currentTarget).get('template') ?? '')
    const template = templates.find((t) => t.id === id)
    if (!template) return
    setBusy(true)
    await onCopy(template)
    setBusy(false)
  }
  return (
    <form aria-label="Copy a template" className="flex flex-wrap items-center gap-2" noValidate onSubmit={(e) => void submit(e)}>
      <select name="template" aria-label="Template" className={selectClass}>
        {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>Copy</Button>
    </form>
  )
}
