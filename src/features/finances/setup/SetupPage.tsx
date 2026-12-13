import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { CatalogRepo } from '../data/catalog-repo'
import { financeKeys } from '../data/query-keys'
import { buildStarterPlan } from '../domain/starter-plan'
import { BucketCard, type BucketActions } from './BucketCard'
import { TemplatePicker } from './TemplatePicker'

const catalogKey = financeKeys.catalog

/** Buckets and categories, then any further setup sections (accounts, rates). */
export function SetupPage({ repo, children }: { repo: CatalogRepo; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="setup-heading">
      <h2 id="setup-heading" className="text-xl font-semibold">Setup</h2>
      <SetupContent repo={repo} />
      {children}
    </section>
  )
}

/** Container: owns data loading and writes; the cards only get callbacks. */
function SetupContent({ repo }: { repo: CatalogRepo }) {
  const queryClient = useQueryClient()
  const catalog = useQuery({ queryKey: catalogKey, queryFn: () => repo.load() })
  const refresh = () => queryClient.invalidateQueries({ queryKey: catalogKey })
  const applyTemplate = useMutation({
    mutationFn: (templateId: string) => repo.applyStarterPlan(catalog.data!.bookId, buildStarterPlan(templateId)),
    onSettled: refresh,
  })

  if (catalog.isPending) return <p aria-busy="true">Loading setup…</p>
  if (catalog.isError) return <p role="alert">Could not load your buckets and categories.</p>

  const { bookId, buckets, categories } = catalog.data
  const then = (p: Promise<void>) => p.then(refresh)
  const actions: BucketActions = {
    addCategory: (bucket, name) => {
      const kind = categories.some((c) => c.bucket_id === bucket.id && c.kind === 'income') ? 'income' : 'expense'
      return then(repo.addCategory(bookId, { bucketId: bucket.id, name, kind }))
    },
    renameCategory: (category, name) => then(repo.updateCategory(category.id, { name })),
    setArchived: (category, archived) =>
      then(repo.updateCategory(category.id, { archived_at: archived ? new Date().toISOString() : null })),
    updateBucket: (bucket, patch) => then(repo.updateBucket(bucket.id, patch)),
  }

  if (buckets.length === 0) {
    return (
      <>
        <TemplatePicker busy={applyTemplate.isPending} onPick={(id) => applyTemplate.mutate(id)} />
        {applyTemplate.isError && <p role="alert">Could not apply the template. Try again.</p>}
      </>
    )
  }

  const total = Number(buckets.reduce((sum, b) => sum + Number(b.target_pct), 0).toFixed(2))
  return (
    <div className="flex flex-col gap-4">
      {total !== 100 && (
        <p role="status" className="text-sm">Targets add up to {total}%, not 100%.</p>
      )}
      {buckets.map((b) => (
        <BucketCard key={b.id} bucket={b} categories={categories.filter((c) => c.bucket_id === b.id)} actions={actions} />
      ))}
    </div>
  )
}
