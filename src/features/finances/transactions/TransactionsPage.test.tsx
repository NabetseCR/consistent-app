import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { AccountsRepo } from '../data/accounts-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import type { Debt, DebtsRepo } from '../data/debts-repo'
import type { Goal, GoalsRepo } from '../data/goals-repo'
import type { RatesRepo } from '../data/rates-repo'
import type { Transaction, TransactionsRepo } from '../data/transactions-repo'
import type { TripOptionsRepo } from '../data/trip-options'
import { monthBounds } from '@/lib/month'
import { toBase } from '../domain/money'
import { TransactionsPage } from './TransactionsPage'

const unused = async () => {
  throw new Error('not used here')
}

function fakes() {
  const stored: Transaction[] = []
  const transactions: TransactionsRepo = {
    loadMonth: async (month) => {
      const { from, to } = monthBounds(month)
      const rows = stored.filter((t) => t.occurred_on >= from && t.occurred_on < to)
      return { bookId: 'book-1', baseCurrency: 'USD', transactions: structuredClone(rows), summary: null }
    },
    // Same derivation as the generated column: round(amount * rate, 2).
    add: async (_book, tx) => {
      stored.unshift({ ...tx, id: `t-${stored.length + 1}`, amount_base: toBase(tx.amount, tx.fx_rate_to_base) })
    },
    remove: async (id) => {
      stored.splice(stored.findIndex((t) => t.id === id), 1)
    },
  }
  const catalog: CatalogRepo = {
    load: async () => ({
      bookId: 'book-1',
      buckets: [],
      categories: [
        { id: 'c-food', bucket_id: 'b', name: 'Food', kind: 'expense', archived_at: null, sort_order: 0 },
        { id: 'c-old', bucket_id: 'b', name: 'Old', kind: 'expense', archived_at: '2026-01-01', sort_order: 1 },
        { id: 'c-salary', bucket_id: 'i', name: 'Salary', kind: 'income', archived_at: null, sort_order: 0 },
      ],
    }),
    applyStarterPlan: unused, addCategory: unused, updateCategory: unused, updateBucket: unused,
  }
  const accounts: AccountsRepo = {
    load: async () => ({
      bookId: 'book-1',
      accounts: [{ id: 'a-bac', name: 'BAC Colones', currency: 'CRC', kind: 'savings', archived_at: null }],
    }),
    add: unused, update: unused,
  }
  const rates: RatesRepo = {
    load: async () => ({
      bookId: 'book-1',
      baseCurrency: 'USD',
      rates: [{ id: 'r1', currency: 'CRC', rate_to_base: '0.001923', valid_from: '2026-12-01' }],
    }),
    add: unused,
  }
  const debt: Debt = {
    debt_id: 'd-car', name: 'Car loan', kind: 'loan', currency: 'CRC', starting_balance: '5000000.00', installment_amount: null,
    starts_on: '2026-01-01', archived_at: null, paid: '0', remaining: '5000000.00', installments_left: null,
  }
  const goal: Goal = {
    goal_id: 'g-trip', name: 'Trip', currency: 'USD', target_amount: '1000.00', target_date: '2027-06-01', archived_at: null,
    saved: '0', pct: '0.00', remaining: '1000.00', monthly_needed: '166.67',
  }
  const goals: GoalsRepo = {
    load: async () => ({ bookId: 'book-1', goals: [goal, { ...goal, goal_id: 'g-old', name: 'Old goal', archived_at: '2026-01-01' }] }),
    add: unused, withdraw: unused, archive: unused,
  }
  const debts: DebtsRepo = { load: async () => ({ bookId: 'book-1', debts: [debt] }), add: unused, archive: unused }
  const trips: TripOptionsRepo = { load: async () => [{ id: 't-japan', name: 'Japan' }] }
  return { stored, repos: { repo: transactions, catalog, accounts, rates, goals, debts, trips } }
}

async function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TransactionsPage {...f.repos} today="2026-12-13" />
    </QueryClientProvider>,
  )
  await screen.findByLabelText('Amount')
  return { ...f, form: screen.getByRole('form', { name: 'Log a transaction' }) }
}

describe('TransactionsPage', () => {
  it('links an expense to a trip and tags it in the list', async () => {
    const { form, stored } = await renderPage()
    await userEvent.type(within(form).getByLabelText('Amount'), '40')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    const trip = within(form).getByLabelText('Trip')
    expect(within(trip).getAllByRole('option').map((o) => o.textContent)).toEqual(['No trip', 'Japan'])
    await userEvent.selectOptions(trip, 'Japan')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))

    expect(stored[0]).toMatchObject({ kind: 'expense', amount: '40.00', trip_id: 't-japan' })
    const list = screen.getByRole('list', { name: 'Transactions' })
    expect(await within(list).findByText('Trip: Japan')).toBeInTheDocument()
    expect(within(form).getByLabelText('Trip')).toHaveValue('')
  })

  it('logs without a trip by default', async () => {
    const { form, stored } = await renderPage()
    await userEvent.type(within(form).getByLabelText('Amount'), '5')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(stored[0]).toMatchObject({ trip_id: null })
  })

  it('offers a currency once it has an exchange rate, and converts with it', async () => {
    const f = fakes()
    f.repos.rates = {
      ...f.repos.rates,
      load: async () => ({
        bookId: 'book-1',
        baseCurrency: 'USD',
        rates: [
          { id: 'r1', currency: 'CRC', rate_to_base: '0.001923', valid_from: '2026-12-01' },
          { id: 'r2', currency: 'JPY', rate_to_base: '0.006667', valid_from: '2026-12-01' },
        ],
      }),
    }
    const { form, stored } = await renderPage(f)
    const options = within(within(form).getByLabelText('Currency')).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['USD', 'CRC', 'PHP', 'JPY'])

    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.type(within(form).getByLabelText('Amount'), '3000')
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), 'JPY')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(stored.at(-1)).toMatchObject({ currency: 'JPY', amount: '3000.00', fx_rate_to_base: '0.006667' })
    expect(await within(screen.getByRole('list', { name: 'Transactions' })).findByText("¥3,000.00")).toBeInTheDocument()
  })

  it('logs a CRC expense with the prefilled rate and shows it in base currency too', async () => {
    const { form, stored } = await renderPage()
    await userEvent.type(within(form).getByLabelText('Amount'), '25,000')
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), 'CRC')
    expect(form).toHaveTextContent('Uses 1 USD ≈ 520.02 CRC from 2026-12-01')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))

    expect(stored[0]).toMatchObject({ kind: 'expense', amount: '25000.00', currency: 'CRC', fx_rate_to_base: '0.001923', occurred_on: '2026-12-13' })
    const list = screen.getByRole('list', { name: 'Transactions' })
    expect(await within(list).findByText('Food')).toBeInTheDocument()
    expect(within(list).getByText(/CRC\s25,000\.00/)).toBeInTheDocument()
    expect(within(list).getByText('≈ $48.08')).toBeInTheDocument()
  })

  it('offers only active categories of the chosen kind', async () => {
    const { form } = await renderPage()
    const names = () => within(within(form).getByLabelText('Category')).getAllByRole('option').map((o) => o.textContent)
    expect(names()).toEqual(['Choose…', 'Food'])
    await userEvent.click(within(form).getByLabelText('Income'))
    expect(names()).toEqual(['Choose…', 'Salary'])
  })

  it("uses the account's currency once an account is picked", async () => {
    const { form } = await renderPage()
    await userEvent.selectOptions(within(form).getByLabelText('Account'), 'BAC Colones')
    expect(within(form).queryByLabelText('Currency')).not.toBeInTheDocument()
    expect(form).toHaveTextContent('CRC from BAC Colones')
  })

  it("pays a debt from an expense, in the debt's currency", async () => {
    const { form, stored } = await renderPage()
    await userEvent.selectOptions(within(form).getByLabelText('Link'), 'Pays Car loan')
    expect(within(form).queryByLabelText('Currency')).not.toBeInTheDocument()
    expect(form).toHaveTextContent('CRC for Car loan')
    await userEvent.type(within(form).getByLabelText('Amount'), '200000')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))

    expect(stored[0]).toMatchObject({ currency: 'CRC', debt_id: 'd-car', goal_id: null, fx_rate_to_base: '0.001923' })
    const list = screen.getByRole('list', { name: 'Transactions' })
    expect(await within(list).findByText('Pays Car loan')).toBeInTheDocument()
  })

  it('funds a goal from an expense, and offers only active goals', async () => {
    const { form, stored } = await renderPage()
    const options = within(within(form).getByLabelText('Link')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Not linked', 'Pays Car loan', 'Funds Trip'])
    await userEvent.selectOptions(within(form).getByLabelText('Link'), 'Funds Trip')
    await userEvent.type(within(form).getByLabelText('Amount'), '250')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(stored[0]).toMatchObject({ currency: 'USD', goal_id: 'g-trip', debt_id: null })
  })

  it("refuses an account whose currency differs from the debt's or goal's", async () => {
    const { form, stored } = await renderPage()
    await userEvent.selectOptions(within(form).getByLabelText('Link'), 'Funds Trip')
    await userEvent.selectOptions(within(form).getByLabelText('Account'), 'BAC Colones')
    await userEvent.type(within(form).getByLabelText('Amount'), '250')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Trip is in USD, but BAC Colones is in CRC. Pick another account or none.')
    expect(stored).toHaveLength(0)
  })

  it('only offers links for expenses', async () => {
    const { form } = await renderPage()
    await userEvent.selectOptions(within(form).getByLabelText('Link'), 'Pays Car loan')
    await userEvent.click(within(form).getByLabelText('Income'))
    expect(within(form).queryByLabelText('Link')).not.toBeInTheDocument()
    expect(within(form).getByLabelText('Currency')).toBeInTheDocument()
  })

  it.each([
    ['-5', 'Amounts are positive. Pick Income or Expense instead.'],
    ['1.234', 'Use at most 2 decimals.'],
    ['', 'Enter an amount.'],
  ])('rejects the amount %j', async (amount, message) => {
    const { form } = await renderPage()
    if (amount) await userEvent.type(within(form).getByLabelText('Amount'), amount)
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
  })

  it('asks for a rate when the currency has none yet, then inverts the one typed', async () => {
    const { form, stored } = await renderPage()
    await userEvent.type(within(form).getByLabelText('Amount'), '100')
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), 'PHP')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('No PHP rate yet. Enter one: 1 USD = ? PHP.')

    await userEvent.type(within(form).getByLabelText('Rate'), '58.5')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    expect(await screen.findByText('≈ $1.71')).toBeInTheDocument()
    expect(stored[0]?.fx_rate_to_base).toBe('0.017094')
  })

  it('moves between months and deletes after confirming', async () => {
    const { form } = await renderPage()
    await userEvent.type(within(form).getByLabelText('Amount'), '12.50')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))
    const list = screen.getByRole('list', { name: 'Transactions' })
    expect(await within(list).findByText('$12.50')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(await screen.findByText('No transactions in November 2026.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Food $12.50' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(await screen.findByText('No transactions in December 2026.')).toBeInTheDocument()
  })
})
