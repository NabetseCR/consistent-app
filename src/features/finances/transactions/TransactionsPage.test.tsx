import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { AccountsRepo } from '../data/accounts-repo'
import type { BankMail, BankRepo } from '../data/bank-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import type { Debt, DebtsRepo } from '../data/debts-repo'
import type { Goal, GoalsRepo } from '../data/goals-repo'
import type { RatesRepo } from '../data/rates-repo'
import type { DueDate, Recorded, RecurringItem, RecurringRepo } from '../data/recurring-repo'
import type { Transaction, TransactionsRepo } from '../data/transactions-repo'
import type { TripOptionsRepo } from '../data/trip-options'
import type { NewTransfer, Transfer, TransfersRepo } from '../data/transfers-repo'
import { monthBounds } from '@/lib/month'
import { baseFromQuote } from '../domain/money'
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
      stored.unshift({ ...tx, id: `t-${stored.length + 1}`, amount_base: baseFromQuote(tx.amount, tx.fx_quote) })
    },
    remove: async (id) => {
      stored.splice(stored.findIndex((t) => t.id === id), 1)
    },
    update: async (id, tx) => {
      const i = stored.findIndex((t) => t.id === id)
      stored[i] = { ...tx, id, amount_base: baseFromQuote(tx.amount, tx.fx_quote) }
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
    add: unused, update: unused, balances: async () => [], inBase: unused, setOpening: unused,
  }
  const rates: RatesRepo = {
    load: async () => ({
      bookId: 'book-1',
      baseCurrency: 'USD',
      rates: [{ id: 'r1', currency: 'CRC', quote: '520', valid_from: '2026-12-01' }],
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
  // Due dates as recurring_schedule leaves them: neither recorded nor skipped.
  const due: DueDate[] = []
  const confirmed: { itemId: string; dueOn: string; tx: Recorded }[] = []
  const skips: string[] = []
  const recurring: RecurringRepo = {
    load: unused, add: unused, update: unused, setPaused: unused, remove: unused,
    due: async () => structuredClone(due),
    confirm: async (_book, itemId, dueOn, tx) => {
      if (confirmed.some((c) => c.itemId === itemId && c.dueOn === dueOn)) throw new Error('Already recorded.')
      confirmed.push({ itemId, dueOn, tx })
      if (tx.kind !== 'transfer') await transactions.add('book-1', tx)
      due.splice(due.findIndex((d) => d.item.id === itemId && d.due_on === dueOn), 1)
    },
    skip: async (_book, itemId, dueOn) => {
      skips.push(`${itemId}@${dueOn}`)
      due.splice(due.findIndex((d) => d.item.id === itemId && d.due_on === dueOn), 1)
    },
    unskip: async (itemId, dueOn) => {
      skips.push(`undo ${itemId}@${dueOn}`)
      due.push(dueFor(itemId, dueOn))
    },
  }
  return { stored, due, confirmed, skips, repos: { repo: transactions, catalog, accounts, rates, goals, debts, trips, recurring } }
}

const recurringItem = (over: Partial<RecurringItem>): RecurringItem => ({
  id: 'rec-rent', name: 'Rent', kind: 'expense', amount: '250000.00', currency: 'CRC', account_id: 'a-bac', category_id: 'c-food',
  to_account_id: null, debt_id: null, goal_id: null, freq: 'months', every: 1, starts_on: '2026-12-01', ends_on: null, paused: false, ...over,
})
const dueItems: Record<string, RecurringItem> = {
  'rec-rent': recurringItem({}),
  'rec-car': recurringItem({ id: 'rec-car', name: 'Car payment', amount: '200000.00', debt_id: 'd-car', starts_on: '2026-11-13' }),
}
const dueFor = (id: string, due_on: string): DueDate => ({ item: dueItems[id] ?? recurringItem({ id }), due_on })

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

  it('clears the form as soon as the transaction is saved, without waiting for every screen to refresh', async () => {
    const f = fakes()
    // The debts reload never finishes: the next entry must not wait for it, or a
    // late reset would wipe what was typed meanwhile.
    let debtLoads = 0
    const debtsLoad = f.repos.debts.load
    f.repos.debts = { ...f.repos.debts, load: () => (++debtLoads === 1 ? debtsLoad() : new Promise(() => {})) }
    const { form, stored } = await renderPage(f)
    await userEvent.type(within(form).getByLabelText('Amount'), '30')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))

    expect(stored).toHaveLength(1)
    await waitFor(() => expect(within(form).getByLabelText('Amount')).toHaveValue(''))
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
          { id: 'r1', currency: 'CRC', quote: '520', valid_from: '2026-12-01' },
          { id: 'r2', currency: 'JPY', quote: '150', valid_from: '2026-12-01' },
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
    expect(stored.at(-1)).toMatchObject({ currency: 'JPY', amount: '3000.00', fx_quote: '150' })
    expect(await within(screen.getByRole('list', { name: 'Transactions' })).findByText("¥3,000.00")).toBeInTheDocument()
  })

  it('logs a CRC expense with the prefilled rate and shows it in base currency too', async () => {
    const { form, stored } = await renderPage()
    await userEvent.type(within(form).getByLabelText('Amount'), '25,000')
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), 'CRC')
    expect(form).toHaveTextContent('Uses 1 USD ≈ 520 CRC from 2026-12-01')
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Food')
    await userEvent.click(within(form).getByRole('button', { name: 'Log' }))

    expect(stored[0]).toMatchObject({ kind: 'expense', amount: '25000.00', currency: 'CRC', fx_quote: '520', occurred_on: '2026-12-13' })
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

    expect(stored[0]).toMatchObject({ currency: 'CRC', debt_id: 'd-car', goal_id: null, fx_quote: '520' })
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
    expect(stored[0]?.fx_quote).toBe('58.5')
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

/** A CRC expense logged at an older rate than the one the rates list now offers (520). */
const logged: Transaction = {
  id: 't-old', kind: 'expense', occurred_on: '2026-12-05', amount: '5000.00', currency: 'CRC', fx_quote: '500',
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
    expect(stored[0]).toMatchObject({ fx_quote: '500', amount_base: '10.00', note: 'lunch with Ana' })
  })

  it('uses a rate typed while editing', async () => {
    const { editor, stored } = await openEditor(logged)
    await userEvent.type(within(editor).getByLabelText('Rate'), '625')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    expect(stored[0]).toMatchObject({ fx_quote: '625', amount_base: '8.00' })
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
      ...logged, currency: 'USD', fx_quote: '1', amount: '20.00', amount_base: '20.00',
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

describe('TransactionsPage recurring items due', () => {
  const dueCard = () => screen.getByRole('region', { name: 'Due' })
  const withDue = () => {
    const f = fakes()
    f.due.push(dueFor('rec-rent', '2026-12-01'), dueFor('rec-car', '2026-12-13'))
    return f
  }

  it('lists what is due today and what is still overdue, oldest first', async () => {
    await renderPage(withDue())
    const rows = within(await screen.findByRole('list', { name: 'Due recurring items' })).getAllByRole('listitem')
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Rent', 'Car payment'])
    expect(rows[0]).toHaveTextContent(/Overdue since Dec 1/)
    expect(rows[0]).toHaveTextContent(/CRC\s250,000\.00/)
    expect(rows[1]).toHaveTextContent(/Due today/)
  })

  it('shows no Due card when nothing is due', async () => {
    await renderPage()
    expect(screen.queryByRole('region', { name: 'Due' })).not.toBeInTheDocument()
  })

  it('records a due item through a prefilled form, with the amount still editable', async () => {
    const { confirmed, stored } = await renderPage(withDue())
    await userEvent.click(await within(dueCard()).findByRole('button', { name: 'Record Rent' }))
    const form = within(dueCard()).getByRole('form', { name: 'Record Rent' })
    expect(within(form).getByLabelText('Amount')).toHaveValue('250000.00')
    expect(within(form).getByLabelText('Date')).toHaveValue('2026-12-01')
    expect(within(form).getByLabelText('Category')).toHaveValue('c-food')
    expect(within(form).getByLabelText('Account')).toHaveValue('a-bac')
    await userEvent.clear(within(form).getByLabelText('Amount'))
    await userEvent.type(within(form).getByLabelText('Amount'), '260000')
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }))

    expect(confirmed).toEqual([{
      itemId: 'rec-rent', dueOn: '2026-12-01',
      tx: {
        kind: 'expense', occurred_on: '2026-12-01', amount: '260000.00', currency: 'CRC', fx_quote: '520',
        category_id: 'c-food', account_id: 'a-bac', debt_id: null, goal_id: null, trip_id: null, note: null,
      },
    }])
    expect(stored).toHaveLength(1)
    await within(dueCard()).findByRole('button', { name: 'Record Car payment' })
    expect(within(dueCard()).queryByRole('listitem', { name: 'Rent' })).not.toBeInTheDocument()
  })

  it('keeps the debt a payment is linked to', async () => {
    const { confirmed } = await renderPage(withDue())
    await userEvent.click(await within(dueCard()).findByRole('button', { name: 'Record Car payment' }))
    const form = within(dueCard()).getByRole('form', { name: 'Record Car payment' })
    expect(within(form).getByLabelText('Link')).toHaveValue('debt:d-car')
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }))
    expect(confirmed[0]?.tx).toMatchObject({ debt_id: 'd-car', occurred_on: '2026-12-13' })
  })

  it('cancels recording without saving', async () => {
    const { confirmed } = await renderPage(withDue())
    await userEvent.click(await within(dueCard()).findByRole('button', { name: 'Record Rent' }))
    await userEvent.click(within(dueCard()).getByRole('button', { name: 'Cancel' }))
    expect(within(dueCard()).queryByRole('form')).not.toBeInTheDocument()
    expect(confirmed).toHaveLength(0)
  })

  it('skips a date, and can undo it', async () => {
    const { skips } = await renderPage(withDue())
    await userEvent.click(await within(dueCard()).findByRole('button', { name: 'Skip Rent' }))
    expect(await within(dueCard()).findByText(/Skipped Rent for Dec 1/)).toBeInTheDocument()
    expect(within(dueCard()).queryByRole('listitem', { name: 'Rent' })).not.toBeInTheDocument()
    await userEvent.click(within(dueCard()).getByRole('button', { name: 'Undo' }))
    expect(await within(dueCard()).findByRole('listitem', { name: 'Rent' })).toBeInTheDocument()
    expect(skips).toEqual(['rec-rent@2026-12-01', 'undo rec-rent@2026-12-01'])
  })

  it('records a due transfer, asking what arrived when the currencies differ', async () => {
    const f = fakes()
    f.repos.accounts = {
      ...f.repos.accounts,
      load: async () => ({
        bookId: 'book-1',
        accounts: [
          { id: 'a-bac', name: 'BAC Colones', currency: 'CRC', kind: 'savings', archived_at: null },
          { id: 'a-usd', name: 'BAC Dollars', currency: 'USD', kind: 'savings', archived_at: null },
        ],
      }),
    }
    f.due.push({
      item: recurringItem({ id: 'rec-save', name: 'Savings', kind: 'transfer', amount: '52000.00', category_id: null, to_account_id: 'a-usd' }),
      due_on: '2026-12-01',
    })
    const { confirmed } = await renderPage(f)
    await userEvent.click(await within(dueCard()).findByRole('button', { name: 'Record Savings' }))
    const form = within(dueCard()).getByRole('form', { name: 'Record Savings' })
    expect(within(form).getByLabelText('From')).toHaveValue('a-bac')
    expect(within(form).getByLabelText('To')).toHaveValue('a-usd')
    expect(within(form).getByLabelText('Amount')).toHaveValue('52000.00')
    expect(within(form).getByLabelText('Date')).toHaveValue('2026-12-01')
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter the amount that arrived.')
    await userEvent.type(within(form).getByLabelText('Arrived'), '100')
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }))

    expect(confirmed).toEqual([{
      itemId: 'rec-save', dueOn: '2026-12-01',
      tx: {
        kind: 'transfer', occurred_on: '2026-12-01', amount: '52000.00', currency: 'CRC', to_amount: '100.00', fx_quote: '520',
        account_id: 'a-bac', to_account_id: 'a-usd', note: null,
      },
    }])
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Due' })).not.toBeInTheDocument())
  })

  it('shows why recording failed and keeps the form', async () => {
    const f = withDue()
    f.confirmed.push({ itemId: 'rec-rent', dueOn: '2026-12-01', tx: {} as never })
    await renderPage(f)
    await userEvent.click(await within(dueCard()).findByRole('button', { name: 'Record Rent' }))
    await userEvent.click(within(dueCard()).getByRole('button', { name: 'Record' }))
    expect(await within(dueCard()).findByRole('alert')).toHaveTextContent('Already recorded.')
    expect(within(dueCard()).getByRole('form', { name: 'Record Rent' })).toBeInTheDocument()
  })
})

describe('TransactionsPage transfers', () => {
  it("shows the month's transfers and saves a new one in the book", async () => {
    const f = fakes()
    const saved: [string, NewTransfer][] = []
    const stored: Transfer[] = [{
      id: 'tr-1', occurred_on: '2026-12-10', amount: '1000.00', currency: 'CRC', to_amount: '1000.00',
      account_id: 'a-bac', to_account_id: 'a-cash', note: null,
    }]
    const asked: string[] = []
    const transfers: TransfersRepo = {
      loadMonth: async (month) => {
        asked.push(month)
        return { bookId: 'book-1', transfers: structuredClone(stored.filter((t) => t.occurred_on.startsWith(month))) }
      },
      add: async (book, t) => {
        saved.push([book, t])
        stored.push({ ...t, id: `tr-${stored.length + 1}` })
      },
      remove: unused,
    }
    const accounts = {
      ...f.repos.accounts,
      load: async () => ({
        bookId: 'book-1',
        accounts: [
          { id: 'a-bac', name: 'BAC Colones', currency: 'CRC', kind: 'savings' as const, archived_at: null },
          { id: 'a-cash', name: 'Cash', currency: 'CRC', kind: 'cash' as const, archived_at: null },
        ],
      }),
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TransactionsPage {...f.repos} accounts={accounts} transfers={transfers} today="2026-12-13" />
      </QueryClientProvider>,
    )
    const card = await screen.findByRole('region', { name: 'Transfers' })
    expect(asked).toEqual(['2026-12'])
    expect(within(card).getByRole('listitem', { name: 'BAC Colones to Cash' })).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: 'New transfer' }))
    const form = within(card).getByRole('form', { name: 'New transfer' })
    await userEvent.selectOptions(within(form).getByLabelText('To'), 'Cash')
    await userEvent.type(within(form).getByLabelText('Amount'), '2000')
    await userEvent.click(within(form).getByRole('button', { name: 'Save transfer' }))
    expect(saved[0]).toEqual(['book-1', expect.objectContaining({ amount: '2000.00', to_account_id: 'a-cash', fx_quote: '520' })])
    expect(await within(card).findAllByRole('listitem', { name: 'BAC Colones to Cash' })).toHaveLength(2)
  })

  it('shows no Transfers card without the repo', async () => {
    await renderPage()
    expect(screen.queryByRole('region', { name: 'Transfers' })).not.toBeInTheDocument()
  })
})

describe('TransactionsPage: bank emails', () => {
  it('logs a waiting email from a form filled with what the bank said', async () => {
    const f = fakes()
    const waiting: BankMail[] = [{
      id: 'e1', received_at: '2026-12-05T15:00:00Z', sender: 'alerts@bank.test', subject: 'Aviso', status: 'read', kind: 'refund', amount: '20.00',
      currency: 'USD', merchant: 'JUEGOS', occurred_on: '2026-12-05', account_id: null, category_id: 'c-salary', match_id: null, action_url: null,
    }]
    const logged: unknown[] = []
    const bank = {
      load: async () => structuredClone({ toSort: [], waiting }),
      log: async (book: string, emailId: string, tx: unknown) => {
        logged.push([book, emailId, tx])
        waiting.pop()
      },
    } as unknown as BankRepo
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TransactionsPage {...f.repos} bank={bank} today="2026-12-13" />
      </QueryClientProvider>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Log JUEGOS' }))
    const form = screen.getByRole('form', { name: 'Log JUEGOS' })
    expect(within(form).getByLabelText('Note')).toHaveValue('JUEGOS')
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }))
    // Money back is income: it is never an expense.
    expect(logged).toEqual([['book-1', 'e1', expect.objectContaining({
      kind: 'income', amount: '20.00', currency: 'USD', occurred_on: '2026-12-05', category_id: 'c-salary', note: 'JUEGOS',
    })]])
    await waitFor(() => expect(screen.queryByRole('region', { name: 'From your bank' })).not.toBeInTheDocument())
  })
})
