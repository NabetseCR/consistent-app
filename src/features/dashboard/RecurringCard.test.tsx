import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { DueDate, RecurringItem, RecurringRepo } from '@/features/finances/data/recurring-repo'
import { RecurringCard } from './RecurringCard'

const item = (id: string, name: string, kind: 'income' | 'expense' = 'expense'): RecurringItem => ({
  id, name, kind, amount: '250000.00', currency: 'CRC', account_id: 'a', category_id: 'c', to_account_id: null,
  debt_id: null, goal_id: null, freq: 'months', every: 1, starts_on: '2026-12-01', ends_on: null, paused: false,
})

function repo(due: DueDate[] | Error, asked: string[] = []) {
  return {
    due: async (today: string) => {
      asked.push(today)
      if (due instanceof Error) throw due
      return due
    },
  } as unknown as RecurringRepo
}

function renderCard(r: RecurringRepo) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <p>Home</p>
        <RecurringCard recurring={r} today="2026-12-15" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

describe('RecurringCard', () => {
  it('lists what is due today and overdue, and sends you to record it', async () => {
    const asked: string[] = []
    renderCard(repo([
      { item: item('r1', 'Rent'), due_on: '2026-12-01' },
      { item: item('r2', 'Salary', 'income'), due_on: '2026-12-15' },
    ], asked))
    const region = await screen.findByRole('region', { name: 'Due' })
    expect(asked).toEqual(['2026-12-15'])
    expect(within(region).getByText('2 recurring items to record')).toBeInTheDocument()
    expect(within(region).getByRole('listitem', { name: 'Rent' })).toHaveTextContent(/CRC\s250,000\.00.*Overdue since Dec 1/)
    expect(within(region).getByRole('listitem', { name: 'Salary' })).toHaveTextContent(/\+CRC\s250,000\.00.*Due today/)
    expect(within(region).getByRole('link', { name: 'Record or skip' })).toHaveAttribute('href', '/finances/transactions')
  })

  it('stays out of the way when nothing is due', async () => {
    renderCard(repo([]))
    await screen.findByText('Home')
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByRole('region', { name: 'Due' })).not.toBeInTheDocument()
  })

  it('says when it could not check', async () => {
    renderCard(repo(new Error('offline')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check recurring items.')
  })
})
