import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Catalog, CatalogRepo } from '../data/catalog-repo'
import { SetupPage } from './SetupPage'

/** In-memory CatalogRepo with the same unique-name rule as the database. */
function fakeRepo(): CatalogRepo {
  const db: Catalog = { bookId: 'book-1', buckets: [], categories: [] }
  let seq = 0
  const id = () => `id-${++seq}`
  const assertFree = (name: string, table: { name: string }[]) => {
    if (table.some((r) => r.name === name)) throw new Error('That name is already used. Pick another one.')
  }
  return {
    load: async () => structuredClone(db),
    applyStarterPlan: async (_book, plan) => {
      for (const b of plan.buckets) {
        const bucketId = id()
        db.buckets.push({ id: bucketId, name: b.name, kind: b.kind, target_pct: b.targetPct, sort_order: b.sortOrder })
        for (const c of b.categories)
          db.categories.push({ id: id(), bucket_id: bucketId, name: c.name, kind: c.kind, archived_at: null, sort_order: c.sortOrder, plan_pct: null })
      }
    },
    addCategory: async (_book, { bucketId, name, kind }) => {
      assertFree(name, db.categories)
      db.categories.push({ id: id(), bucket_id: bucketId, name, kind, archived_at: null, sort_order: 999, plan_pct: null })
    },
    updateCategory: async (catId, patch) => {
      if (patch.name) assertFree(patch.name, db.categories)
      Object.assign(db.categories.find((c) => c.id === catId)!, patch)
    },
    updateBucket: async (bucketId, patch) => {
      Object.assign(db.buckets.find((b) => b.id === bucketId)!, patch)
    },
  }
}

async function renderWithTemplate() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SetupPage repo={fakeRepo()} />
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Use 50/30/20' }))
  return screen.findByRole('region', { name: 'Needs' })
}

describe('SetupPage', () => {
  it('offers bucket templates on first run and applies the chosen one', async () => {
    const needs = await renderWithTemplate()
    expect(within(needs).getByText('50% target')).toBeInTheDocument()
    expect(within(needs).getByText('Food')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Income' })).toHaveTextContent('Salary')
    expect(screen.queryByRole('button', { name: /use 50\/30\/20/i })).not.toBeInTheDocument()
  })

  it('adds a category to a bucket', async () => {
    const needs = await renderWithTemplate()
    await userEvent.type(within(needs).getByLabelText('New category in Needs'), 'Internet')
    await userEvent.click(within(needs).getByRole('button', { name: 'Add' }))
    expect(await within(needs).findByText('Internet')).toBeInTheDocument()
  })

  it('rejects an empty or duplicate category name', async () => {
    const needs = await renderWithTemplate()
    await userEvent.click(within(needs).getByRole('button', { name: 'Add' }))
    expect(await within(needs).findByRole('alert')).toHaveTextContent('Enter a name.')

    await userEvent.type(within(needs).getByLabelText('New category in Needs'), 'Gym')
    await userEvent.click(within(needs).getByRole('button', { name: 'Add' }))
    expect(await within(needs).findByRole('alert')).toHaveTextContent('already used')
  })

  it('renames and archives a category, and can restore it', async () => {
    const needs = await renderWithTemplate()
    await userEvent.click(within(needs).getByRole('button', { name: 'Rename Gas' }))
    const input = within(needs).getByLabelText('New name for Gas')
    await userEvent.clear(input)
    await userEvent.type(input, 'Fuel')
    await userEvent.click(within(needs).getByRole('button', { name: 'Save' }))
    expect(await within(needs).findByText('Fuel')).toBeInTheDocument()

    await userEvent.click(within(needs).getByRole('button', { name: 'Archive Fuel' }))
    await userEvent.click(await within(needs).findByRole('button', { name: 'Restore Fuel' }))
    expect(await within(needs).findByRole('button', { name: 'Archive Fuel' })).toBeInTheDocument()
  })

  it('edits a bucket target and warns when targets do not add up to 100%', async () => {
    const needs = await renderWithTemplate()
    await userEvent.click(within(needs).getByRole('button', { name: 'Edit Needs' }))
    const pct = within(needs).getByLabelText('Target %')
    await userEvent.clear(pct)
    await userEvent.type(pct, '55')
    await userEvent.click(within(needs).getByRole('button', { name: 'Save' }))
    expect(await within(needs).findByText('55% target')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Targets add up to 105%, not 100%.')
  })

  it('rejects a target outside 0–100', async () => {
    const needs = await renderWithTemplate()
    await userEvent.click(within(needs).getByRole('button', { name: 'Edit Needs' }))
    const pct = within(needs).getByLabelText('Target %')
    await userEvent.clear(pct)
    await userEvent.type(pct, '120')
    await userEvent.click(within(needs).getByRole('button', { name: 'Save' }))
    expect(await within(needs).findByRole('alert')).toHaveTextContent('Use a number from 0 to 100.')
  })
})
