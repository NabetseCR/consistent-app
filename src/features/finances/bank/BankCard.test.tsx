import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { BankMail, BankRepo, ToSort } from '../data/bank-repo'
import type { Category } from '../data/catalog-repo'
import { BankCard } from './BankCard'

const categories: Category[] = [
  { id: 'c-unsorted', bucket_id: 'u', name: 'Unsorted', kind: 'expense', archived_at: null, sort_order: 999 },
  { id: 'c-food', bucket_id: 'b', name: 'Food', kind: 'expense', archived_at: null, sort_order: 0 },
  { id: 'c-old', bucket_id: 'b', name: 'Old', kind: 'expense', archived_at: '2026-01-01', sort_order: 1 },
  { id: 'c-salary', bucket_id: 'i', name: 'Salary', kind: 'income', archived_at: null, sort_order: 0 },
]
const sortable = (over: Partial<ToSort> = {}): ToSort => ({
  id: 't1', kind: 'expense', amount: '12500.00', currency: 'CRC', occurred_on: '2026-12-05', merchant: 'SUPER VERDE', subject: 'Aviso', category_id: 'c-unsorted', ...over,
})
const mail = (over: Partial<BankMail> = {}): BankMail => ({
  id: 'e1', received_at: '2026-12-05T15:00:00Z', sender: 'alerts@bank.test', subject: 'Aviso de compra', status: 'read', kind: 'expense',
  amount: '20.00', currency: 'USD', merchant: 'JUEGOS', occurred_on: '2026-12-05', account_id: null, category_id: null, match_id: null, action_url: null, ...over,
})

function fake(toSort: ToSort[], waiting: BankMail[] = []) {
  const calls: string[] = []
  const drop = (id: string) => waiting.splice(waiting.findIndex((m) => m.id === id), 1)
  const repo = {
    load: async () => structuredClone({ toSort, waiting }),
    sort: async (id: string, category: string) => {
      calls.push(`sort ${id} ${category}`)
      const same = toSort.filter((t) => t.merchant === toSort.find((x) => x.id === id)?.merchant)
      for (const t of same) toSort.splice(toSort.indexOf(t), 1)
      return same.length
    },
    link: async (id: string, tx: string) => { calls.push(`link ${id} ${tx}`); drop(id) },
    dismiss: async (id: string) => { calls.push(`dismiss ${id}`); drop(id) },
  } as unknown as BankRepo
  return { repo, calls }
}

async function renderCard(f: ReturnType<typeof fake>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <p>Page</p>
      <BankCard repo={f.repo} categories={categories} onChanged={async () => { await client.invalidateQueries() }}
        renderForm={(m, close) => <button onClick={close}>form for {m.id}</button>} />
    </QueryClientProvider>,
  )
}

describe('BankCard', () => {
  it('sorts a new store once, with only the categories that fit', async () => {
    const f = fake([sortable(), sortable({ id: 't2', amount: '3000.00' }), sortable({ id: 't3', merchant: 'TIENDA AZUL' })])
    await renderCard(f)
    const region = await screen.findByRole('region', { name: 'From your bank' })
    const row = within(region).getAllByRole('listitem', { name: 'SUPER VERDE' })[0]!
    expect(row).toHaveTextContent(/CRC\s12,500\.00.*Dec 5/)
    const picker = within(row).getByLabelText('Category for SUPER VERDE')
    expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose category…', 'Food'])
    await userEvent.selectOptions(picker, 'Food')
    expect(f.calls).toEqual(['sort t1 c-food'])
    expect(await within(region).findByText('Sorted 2 from SUPER VERDE. Next time it goes to Food by itself.')).toBeInTheDocument()
    expect(within(region).queryByRole('listitem', { name: 'SUPER VERDE' })).not.toBeInTheDocument()
    expect(within(region).getByRole('listitem', { name: 'TIENDA AZUL' })).toBeInTheDocument()
  })

  it('without a store name, sorts just that one and promises nothing', async () => {
    const f = fake([sortable({ merchant: null })])
    await renderCard(f)
    await userEvent.selectOptions(await screen.findByLabelText('Category for Aviso'), 'Food')
    expect(await screen.findByText('Sorted into Food.')).toBeInTheDocument()
  })

  it('offers to log or dismiss what it could not log by itself', async () => {
    const f = fake([], [mail()])
    await renderCard(f)
    const row = await screen.findByRole('listitem', { name: 'JUEGOS' })
    await userEvent.click(within(row).getByRole('button', { name: 'Log JUEGOS' }))
    await userEvent.click(within(row).getByRole('button', { name: 'form for e1' }))
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss JUEGOS' }))
    expect(f.calls).toEqual(['dismiss e1'])
  })

  it('an email it could not read says so', async () => {
    await renderCard(fake([], [mail({ status: 'unreadable', kind: null, amount: null, currency: null, merchant: null, occurred_on: null })]))
    expect(await screen.findByRole('listitem', { name: 'Aviso de compra' })).toHaveTextContent('Could not read this email. Check it and log it by hand.')
  })

  it('links one that is already logged', async () => {
    const f = fake([], [mail({ match_id: 't9' })])
    await renderCard(f)
    await userEvent.click(await screen.findByRole('button', { name: 'JUEGOS is already logged' }))
    expect(f.calls).toEqual(['link e1 t9'])
  })

  it('shows Gmail’s confirmation link', async () => {
    const url = 'https://mail-settings.google.com/mail/vf-example'
    await renderCard(fake([], [mail({ status: 'unreadable', amount: null, merchant: null, subject: 'Gmail Forwarding Confirmation', action_url: url })]))
    const link = await screen.findByRole('link', { name: 'Confirm forwarding' })
    expect(link).toHaveAttribute('href', url)
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByRole('button', { name: /^Log/ })).not.toBeInTheDocument()
  })

  it('stays out of the way when there is nothing to do', async () => {
    await renderCard(fake([]))
    await screen.findByText('Page')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})
