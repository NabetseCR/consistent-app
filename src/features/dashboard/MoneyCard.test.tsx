import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { AccountsRepo, BaseBalance } from '@/features/finances/data/accounts-repo'
import type { BudgetMonth, BudgetRepo, BudgetRow } from '@/features/finances/data/budget-repo'
import type { CatalogRepo } from '@/features/finances/data/catalog-repo'
import { MoneyCard } from './MoneyCard'

const catalog = {
  load: async () => ({
    bookId: 'book-1',
    buckets: [],
    categories: [
      { id: 'c-food', bucket_id: 'b', name: 'Food', kind: 'expense', archived_at: null, sort_order: 0 },
      { id: 'c-fun', bucket_id: 'b', name: 'Fun', kind: 'expense', archived_at: null, sort_order: 1 },
      { id: 'c-gas', bucket_id: 'b', name: 'Gas', kind: 'expense', archived_at: null, sort_order: 2 },
    ],
  }),
} as unknown as CatalogRepo

function repo(month: Partial<BudgetMonth>, asked: string[] = []): BudgetRepo {
  return {
    loadMonth: async (m: string) => {
      asked.push(m)
      return {
        bookId: 'book-1', baseCurrency: 'USD', budgetId: 'bud-1', rows: [], shares: [], previousHasPlan: false,
        summary: { income: '0', planned_total: '0', spent_total: '0', unallocated: '0' },
        ...month,
      }
    },
  } as unknown as BudgetRepo
}

const row = (category_id: string, planned: string, spent: string, remaining: string): BudgetRow => ({ category_id, planned, spent, remaining })

/** Mirrors balances_in_base: total and unconverted repeat on every row. */
function accounts(balances: Omit<BaseBalance, 'total' | 'unconverted'>[] = [], total = '0.00'): AccountsRepo {
  const unconverted = balances.filter((b) => b.balance_base === null).length
  return {
    inBase: async () => ({ baseCurrency: 'USD', balances: balances.map((b) => ({ ...b, total, unconverted })) }),
  } as unknown as AccountsRepo
}
const balance = (account_id: string, name: string, currency: string, kind: BaseBalance['kind'], amount: string, base: string | null) =>
  ({ account_id, name, currency, kind, balance: amount, balance_base: base })

async function renderCard(budget: BudgetRepo, accountsRepo: AccountsRepo = accounts()) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <MoneyCard budget={budget} catalog={catalog} accounts={accountsRepo} today="2026-12-15" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const region = await screen.findByRole('region', { name: 'Money' })
  await within(region).findByText(/December 2026/)
  return region
}

describe('MoneyCard', () => {
  it('shows this month’s spending against the plan, per category, from the SQL view', async () => {
    const asked: string[] = []
    const region = await renderCard(
      repo(
        {
          rows: [row('c-food', '100.00', '55.00', '45.00'), row('c-gas', '60.00', '0', '60.00')],
          summary: { income: '1000.00', planned_total: '160.00', spent_total: '55.00', unallocated: '840.00' },
        },
        asked,
      ),
    )
    expect(asked).toEqual(['2026-12'])
    expect(region).toHaveTextContent('$55.00 spent of $160.00 planned in December 2026')
    const food = within(region).getByRole('listitem', { name: 'Food' })
    expect(food).toHaveTextContent('$55.00 spent · $45.00 left')
    expect(within(food).getByRole('meter', { name: 'Food' })).toHaveAttribute('aria-valuetext', '$55.00 of $100.00')
    expect(region).not.toHaveTextContent('Over')
  })

  it('puts categories over budget first and highlights them', async () => {
    const region = await renderCard(
      repo({
        rows: [row('c-food', '100.00', '20.00', '80.00'), row('c-fun', '50.00', '72.50', '-22.50'), row('c-gas', '0', '15.00', '-15.00')],
        summary: { income: '0', planned_total: '150.00', spent_total: '107.50', unallocated: '0' },
      }),
    )
    const names = within(within(region).getByRole('list', { name: 'Spending this month' })).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))
    expect(names).toEqual(['Fun', 'Gas', 'Food'])
    expect(within(region).getByRole('listitem', { name: 'Fun' })).toHaveTextContent('Over by $22.50')
    expect(within(region).getByRole('listitem', { name: 'Gas' })).toHaveTextContent('Not planned')
    expect(region).toHaveTextContent('2 categories over budget')
  })

  it('shows the total balance in base currency and each account in its own', async () => {
    const region = await renderCard(repo({}), accounts([
      balance('a-usd', 'Dollars', 'USD', 'checking', '100.00', '100.00'),
      balance('a-crc', 'BAC Colones', 'CRC', 'savings', '52000.00', '100.00'),
      balance('a-card', 'Card', 'USD', 'credit', '-30.00', '-30.00'),
    ], '170.00'))
    const balances = await within(region).findByRole('list', { name: 'Accounts' })
    expect(region).toHaveTextContent('Total balance $170.00')
    expect(within(balances).getByRole('listitem', { name: 'Dollars' })).toHaveTextContent('$100.00')
    expect(within(balances).getByRole('listitem', { name: 'BAC Colones' })).toHaveTextContent('CRC 52,000.00 ≈ $100.00')
    expect(within(balances).getByRole('listitem', { name: 'Card' })).toHaveTextContent('-$30.00')
    expect(region).not.toHaveTextContent('no exchange rate')
  })

  it('says which accounts are left out of the total for lack of a rate', async () => {
    const region = await renderCard(repo({}), accounts([
      balance('a-usd', 'Dollars', 'USD', 'checking', '100.00', '100.00'),
      balance('a-eur', 'Euros', 'EUR', 'savings', '10.00', null),
    ], '100.00'))
    expect(await within(region).findByRole('listitem', { name: 'Euros' })).toHaveTextContent('€10.00 · no rate')
    expect(within(region).getByRole('status')).toHaveTextContent('1 account has no exchange rate yet, so it is not in the total.')
  })

  it('invites adding an account when there is none', async () => {
    const region = await renderCard(repo({}))
    expect(await within(region).findByRole('link', { name: 'Add an account' })).toHaveAttribute('href', '/finances/setup')
    expect(region).not.toHaveTextContent('Total balance')
  })

  it('invites a plan when the month has none', async () => {
    const region = await renderCard(repo({ budgetId: null, rows: [], summary: null }))
    expect(region).toHaveTextContent('No budget for December 2026 yet.')
    expect(within(region).getByRole('link', { name: 'Plan it' })).toHaveAttribute('href', '/finances/budget')
  })
})
