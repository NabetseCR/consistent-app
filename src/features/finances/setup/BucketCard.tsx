import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { Bucket, Category } from '../data/catalog-repo'
import { NameForm } from './NameForm'

export type BucketActions = {
  addCategory: (bucket: Bucket, name: string) => Promise<void>
  renameCategory: (category: Category, name: string) => Promise<void>
  setArchived: (category: Category, archived: boolean) => Promise<void>
  updateBucket: (bucket: Bucket, patch: { name: string; target_pct: number }) => Promise<void>
}

export function BucketCard({ bucket, categories, actions }: { bucket: Bucket; categories: Category[]; actions: BucketActions }) {
  const headingId = useId()
  const [editing, setEditing] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)

  return (
    <Card role="region" aria-labelledby={headingId}>
      <CardHeader>
        {editing ? (
          <BucketForm bucket={bucket} onCancel={() => setEditing(false)} onSave={async (patch) => {
            await actions.updateBucket(bucket, patch)
            setEditing(false)
          }} />
        ) : (
          <div className="flex items-baseline gap-3">
            <h3 id={headingId} className="font-semibold">{bucket.name}</h3>
            <span className="text-muted-foreground text-sm">{bucket.target_pct}% target</span>
            <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Edit ${bucket.name}`} onClick={() => setEditing(true)}>
              Edit
            </Button>
          </div>
        )}
        {editing && <h3 id={headingId} className="sr-only">{bucket.name}</h3>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="flex flex-col divide-y">
          {categories.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5">
              {renaming === c.id ? (
                <NameForm label={`New name for ${c.name}`} submitLabel="Save" defaultValue={c.name} onCancel={() => setRenaming(null)}
                  onSubmit={async (name) => {
                    await actions.renameCategory(c, name)
                    setRenaming(null)
                  }} />
              ) : (
                <>
                  <span className={c.archived_at ? 'text-muted-foreground line-through' : ''}>{c.name}</span>
                  <span className="ml-auto flex gap-1">
                    <Button size="sm" variant="ghost" aria-label={`Rename ${c.name}`} onClick={() => setRenaming(c.id)}>
                      Rename
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`${c.archived_at ? 'Restore' : 'Archive'} ${c.name}`}
                      onClick={() => void actions.setArchived(c, !c.archived_at)}>
                      {c.archived_at ? 'Restore' : 'Archive'}
                    </Button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
        <NameForm label={`New category in ${bucket.name}`} submitLabel="Add" onSubmit={(name) => actions.addCategory(bucket, name)} />
      </CardContent>
    </Card>
  )
}

const bucketSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use 80 characters or fewer.'),
  target_pct: z.coerce.number<string>({ error: 'Use a number from 0 to 100.' }).min(0, 'Use a number from 0 to 100.').max(100, 'Use a number from 0 to 100.'),
})

function BucketForm({ bucket, onSave, onCancel }: {
  bucket: Bucket
  onSave: (patch: z.output<typeof bucketSchema>) => Promise<void>
  onCancel: () => void
}) {
  const form = useForm({ resolver: zodResolver(bucketSchema), defaultValues: { name: bucket.name, target_pct: String(bucket.target_pct) } })
  const { errors, isSubmitting } = form.formState
  const error = errors.name?.message ?? errors.target_pct?.message ?? errors.root?.message
  const submit = form.handleSubmit(async (patch) => {
    try {
      await onSave(patch)
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2" noValidate>
      <Input aria-label="Bucket name" className="h-8 max-w-48" {...form.register('name')} />
      <Input aria-label="Target %" inputMode="decimal" className="h-8 w-20" {...form.register('target_pct')} />
      <Button type="submit" size="sm" disabled={isSubmitting}>Save</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}
