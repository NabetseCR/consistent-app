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
    update: async (id, tx) => {
      const i = stored.findIndex((t) => t.id === id)
      stored[i] = { ...tx, id, amount_base: toBase(tx.amount, tx.fx_rate_to_base) }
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

/** A CRC expense logged at an older rate than the one the rates list now offers (0.001923). */
const logged: Transaction = {
  id: 't-old', kind: 'expense', occurred_on: '2026-12-05', amount: '5000.00', currency: 'CRC', fx_rate_to_base: '0.002000',
  amount_base: '10.00', category_id: 'c-food', account_id: null, debt_id: null, goal_id: null, trip_id: null, note: 'lunch',
}

async function openEditor(seed: Transaction, f = fakes()) {
  f.stored.push(structuredClone(seed))
  await renderPage(f)
  const list = screen.getByRole('list', { name: 'Transactions' })
  const [edit] = await within(list).findAllByRole('button', { name: /^Edit / })
  await userEvent.click(edit!)
  return { ...f, list, editor: within(list).getByRole('form', { name: 'Edit transaction' }) }
}

describe('TransactionsPage editing', () => {
  it('edits a transaction in its row, pre-filled, and saves it', async () => {
    const { editor, stored, list } = await openEditor(logged)
    expect(within(editor).getByLabelText('Amount')).toHaveValue('5000.00')
    expect(within(editor).getByLabelText('Date')).toHaveValue('2026-12-05')
    expect(within(editor).getByLabelText('Category')).toHaveValue('c-food')
    expect(within(editor).getByLabelText('Note')).toHaveValue('lunch')

    await userEvent.clear(within(editor).getByLabelText('Amount'))
    await userEvent.type(within(editor).getByLabelText('Amount'), '6000')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({ id: 't-old', amount: '6000.00', note: 'lunch' })
    expect(await within(list).findByText(/6,000\.00/)).toBeInTheDocument()
    expect(within(list).queryByRole('form', { name: 'Edit transaction' })).not.toBeInTheDocument()
  })

  it('keeps the rate it was logged with, so fixing a note never re-prices it', async () => {
    const { editor, stored } = await openEditor(logged)
    expect(within(editor).getByText(/Keeps the rate it was logged with/)).toBeInTheDocument()
    await userEvent.type(within(editor).getByLabelText('Note'), ' with Ana')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    expect(stored[0]).toMatchObject({ fx_rate_to_base: '0.002000', amount_base: '10.00', note: 'lunch with Ana' })
  })

  it('uses a rate typed while editing', async () => {
    const { editor, stored } = await openEditor(logged)
    await userEvent.type(within(editor).getByLabelText('Rate'), '625')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    expect(stored[0]).toMatchObject({ fx_rate_to_base: '0.001600', amount_base: '8.00' })
  })

  it('keeps an archived category, account and goal instead of silently dropping them', async () => {
    const f = fakes()
    f.repos.accounts = {
      ...f.repos.accounts,
      load: async () => ({
        bookId: 'book-1',
        accounts: [{ id: 'a-closed', name: 'Old card', currency: 'USD', kind: 'credit', archived_at: '2026-06-01' }],
      }),
    }
    const archived: Transaction = {
      ...logged, currency: 'USD', fx_rate_to_base: '1', amount: '20.00', amount_base: '20.00',
      category_id: 'c-old', account_id: 'a-closed', goal_id: 'g-old', trip_id: 't-gone',
    }
    const { editor, stored } = await openEditor(archived, f)
    expect(within(editor).getByLabelText('Category')).toHaveValue('c-old')
    expect(within(editor).getByLabelText('Account')).toHaveValue('a-closed')
    expect(within(editor).getByLabelText('Link')).toHaveValue('goal:g-old')
    expect(within(editor).getByLabelText('Trip')).toHaveValue('t-gone')

    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    expect(stored[0]).toMatchObject({ category_id: 'c-old', account_id: 'a-closed', goal_id: 'g-old', trip_id: 't-gone' })
  })

  it('cancels without saving, and only one row is edited at a time', async () => {
    const f = fakes()
    f.stored.push({ ...logged, id: 't-2', note: 'second' })
    const { editor, stored, list } = await openEditor(logged, f)
    await userEvent.clear(within(editor).getByLabelText('Amount'))
    await userEvent.type(within(editor).getByLabelText('Amount'), '1')
    await userEvent.click(within(editor).getByRole('button', { name: 'Cancel' }))
    expect(stored.map((t) => t.amount)).toEqual(['5000.00', '5000.00'])
    expect(within(list).queryByRole('form', { name: 'Edit transaction' })).not.toBeInTheDocument()

    const [first, second] = within(list).getAllByRole('button', { name: /^Edit / })
    await userEvent.click(first!)
    await userEvent.click(second!)
    expect(within(list).getAllByRole('form', { name: 'Edit transaction' })).toHaveLength(1)
  })

  it('keeps the editor open and shows the error when saving fails', async () => {
    const f = fakes()
    f.repos.repo = { ...f.repos.repo, update: async () => { throw new Error('Could not save this transaction.') } }
    const { editor, list } = await openEditor(logged, f)
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    expect(await within(editor).findByRole('alert')).toHaveTextContent('Could not save this transaction.')
    expect(within(list).getByRole('form', { name: 'Edit transaction' })).toBeInTheDocument()
  })
})
