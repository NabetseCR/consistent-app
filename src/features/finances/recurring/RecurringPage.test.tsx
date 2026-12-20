import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Account, AccountsRepo } from '../data/accounts-repo'
import type { Category, CatalogRepo } from '../data/catalog-repo'
import type { Debt, DebtsRepo } from '../data/debts-repo'
import type { Goal, GoalsRepo } from '../data/goals-repo'
import type { NewRecurringItem, RecurringItem, RecurringRepo } from '../data/recurring-repo'
import { RecurringPage } from './RecurringPage'

const accounts: Account[] = [
  { id: 'acc-bank', name: 'Bank', currency: 'CRC', kind: 'checking', archived_at: null },
  { id: 'acc-usd', name: 'Dollars', currency: 'USD', kind: 'savings', archived_at: null },
  { id: 'acc-old', name: 'Old card', currency: 'CRC', kind: 'credit', archived_at: '2026-01-01T00:00:00Z' },
]
const category = (id: string, name: string, kind: 'income' | 'expense'): Category =>
  ({ id, bucket_id: 'b', name, kind, archived_at: null, sort_order: 0, plan_pct: null })
const categories = [category('cat-rent', 'Rent', 'expense'), category('cat-car', 'Car', 'expense'), category('cat-salary', 'Salary', 'income')]
const debts = [{ debt_id: 'debt-car', name: 'Car loan', currency: 'CRC', archived_at: null }] as Debt[]
const goals = [{ goal_id: 'goal-trip', name: 'Trip', currency: 'USD', archived_at: null }] as Goal[]

const item = (over: Partial<RecurringItem>): RecurringItem => ({
  id: 'rec-rent', name: 'Rent', kind: 'expense', amount: '250000.00', currency: 'CRC', account_id: 'acc-bank', category_id: 'cat-rent',
  to_account_id: null, debt_id: null, goal_id: null, freq: 'months', every: 1, starts_on: '2026-12-01', ends_on: null, paused: false, ...over,
})

function fakes(items: RecurringItem[] = [item({})], accountList = accounts) {
  const added: NewRecurringItem[] = []
  const updated: [string, NewRecurringItem][] = []
  const paused: [string, boolean][] = []
  const removed: string[] = []
  const patch = (id: string, p: Partial<RecurringItem>) => items.splice(0, items.length, ...items.map((i) => (i.id === id ? { ...i, ...p } : i)))
  const repo: RecurringRepo = {
    load: async () => ({ bookId: 'book-1', items: [...items] }),
    add: async (_book, i) => {
      added.push(i)
      items.push({ ...i, id: `rec-${added.length}`, paused: false })
    },
    update: async (id, i) => {
      updated.push([id, i])
      patch(id, i)
    },
    setPaused: async (id, p) => {
      paused.push([id, p])
      patch(id, { paused: p })
    },
    remove: async (id) => {
      removed.push(id)
      items.splice(items.findIndex((i) => i.id === id), 1)
    },
    due: async () => [], confirm: async () => {}, skip: async () => {}, unskip: async () => {},
  }
  return {
    added, updated, paused, removed,
    props: {
      repo,
      catalog: { load: async () => ({ bookId: 'book-1', buckets: [], categories }) } as unknown as CatalogRepo,
      accounts: { load: async () => ({ bookId: 'book-1', accounts: accountList }) } as unknown as AccountsRepo,
      debts: { load: async () => ({ bookId: 'book-1', debts }) } as unknown as DebtsRepo,
      goals: { load: async () => ({ bookId: 'book-1', goals }) } as unknown as GoalsRepo,
    },
  }
}

async function renderPage(f = fakes()) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <RecurringPage {...f.props} today="2026-12-18" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  // Shown only once everything has loaded (the heading also shows while loading).
  await screen.findByText(/Each one is suggested on its due date/)
  return f
}

const form = () => screen.getByRole('form', { name: 'New recurring item' })
const field = (label: string) => within(form()).getByLabelText(label)

describe('RecurringPage', () => {
  it('lists each item with its amount, how it repeats, and where it goes', async () => {
    await renderPage(fakes([
      item({}),
      item({ id: 'rec-salary', name: 'Salary', kind: 'income', amount: '600000.00', category_id: 'cat-salary', freq: 'semimonthly' }),
      item({ id: 'rec-cut', name: 'Haircut', amount: '8000.00', freq: 'weeks', every: 2, starts_on: '2026-12-04', paused: true }),
    ]))
    const rent = await screen.findByRole('listitem', { name: 'Rent' })
    expect(rent).toHaveTextContent(/CRC\s250,000\.00/)
    expect(rent).toHaveTextContent('Monthly on the 1st')
    expect(rent).toHaveTextContent('Expense · Bank · Rent')
    const salary = screen.getByRole('listitem', { name: 'Salary' })
    expect(salary).toHaveTextContent('15th and last day of each month')
    expect(salary).toHaveTextContent('Income · Bank · Salary')
    expect(screen.getByRole('listitem', { name: 'Haircut' })).toHaveTextContent('Every 2 weeks on Fridays · Paused')
  })

  it('describes a transfer by where the money goes', async () => {
    await renderPage(fakes([
      item({ id: 'rec-save', name: 'Savings', kind: 'transfer', amount: '50000.00', category_id: null, to_account_id: 'acc-usd' }),
    ]))
    expect(await screen.findByRole('listitem', { name: 'Savings' })).toHaveTextContent('Transfer · Bank → Dollars')
  })

  it('says how to start when there are no items', async () => {
    await renderPage(fakes([]))
    expect(await screen.findByText(/No recurring items yet/)).toBeInTheDocument()
  })

  it('adds a monthly expense in the account currency, starting today', async () => {
    const { added } = await renderPage(fakes([]))
    await userEvent.type(field('Name'), 'Rent')
    await userEvent.type(field('Amount'), '250,000')
    expect(form()).toHaveTextContent('CRC from Bank')
    await userEvent.selectOptions(field('Category'), 'Rent')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(added).toEqual([{
      name: 'Rent', kind: 'expense', amount: '250000.00', currency: 'CRC', account_id: 'acc-bank', to_account_id: null, category_id: 'cat-rent',
      debt_id: null, goal_id: null, freq: 'months', every: 1, starts_on: '2026-12-18', ends_on: null,
    }])
    expect(await screen.findByRole('listitem', { name: 'Rent' })).toHaveTextContent('Monthly on the 18th')
  })

  it('adds a transfer to another account, which has no category', async () => {
    const { added } = await renderPage(fakes([]))
    await userEvent.click(within(form()).getByLabelText('Transfer'))
    expect(within(form()).queryByLabelText('Category')).not.toBeInTheDocument()
    await userEvent.type(field('Name'), 'Savings')
    await userEvent.type(field('Amount'), '50000')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(within(form()).getByRole('alert')).toHaveTextContent('Pick where the money goes.')
    await userEvent.selectOptions(field('To'), 'Bank')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(within(form()).getByRole('alert')).toHaveTextContent('Pick two different accounts.')
    await userEvent.selectOptions(field('To'), 'Dollars')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(added).toEqual([{
      name: 'Savings', kind: 'transfer', amount: '50000.00', currency: 'CRC', account_id: 'acc-bank', to_account_id: 'acc-usd', category_id: null,
      debt_id: null, goal_id: null, freq: 'months', every: 1, starts_on: '2026-12-18', ends_on: null,
    }])
    expect(await screen.findByRole('listitem', { name: 'Savings' })).toHaveTextContent('Transfer · Bank → Dollars')
  })

  it('adds the salary twice a month, which has no interval', async () => {
    const { added } = await renderPage(fakes([]))
    await userEvent.click(within(form()).getByLabelText('Income'))
    await userEvent.type(field('Name'), 'Salary')
    await userEvent.type(field('Amount'), '600000')
    await userEvent.selectOptions(field('Category'), 'Salary')
    await userEvent.selectOptions(field('Repeats'), '15th and last day')
    expect(within(form()).queryByLabelText('Every')).not.toBeInTheDocument()
    await userEvent.clear(field('Starts'))
    await userEvent.type(field('Starts'), '2026-12-15')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(added[0]).toMatchObject({ kind: 'income', category_id: 'cat-salary', freq: 'semimonthly', every: 1, starts_on: '2026-12-15' })
  })

  it('repeats every few weeks, months or years, with an optional end', async () => {
    const { added } = await renderPage(fakes([]))
    await userEvent.type(field('Name'), 'Dental cleaning')
    await userEvent.type(field('Amount'), '35000')
    await userEvent.selectOptions(field('Category'), 'Car')
    await userEvent.clear(field('Every'))
    await userEvent.type(field('Every'), '3')
    await userEvent.selectOptions(field('Repeats'), 'months')
    await userEvent.type(field('Ends (optional)'), '2027-12-31')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(added[0]).toMatchObject({ freq: 'months', every: 3, ends_on: '2027-12-31' })
  })

  it('pays a debt or funds a goal only in the account currency, as the database requires', async () => {
    const { added } = await renderPage(fakes([]))
    // Bank is in CRC: the CRC car loan is offered, the USD trip goal is not.
    const link = field('Link') as HTMLSelectElement
    expect([...link.options].map((o) => o.text)).toEqual(['Not linked', 'Pays Car loan'])
    await userEvent.selectOptions(field('Account'), 'Dollars')
    expect([...(field('Link') as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Not linked', 'Funds Trip'])
    await userEvent.selectOptions(field('Account'), 'Bank')
    await userEvent.type(field('Name'), 'Car loan')
    await userEvent.type(field('Amount'), '200000')
    await userEvent.selectOptions(field('Category'), 'Car')
    await userEvent.selectOptions(field('Link'), 'Pays Car loan')
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(added[0]).toMatchObject({ kind: 'expense', currency: 'CRC', debt_id: 'debt-car', goal_id: null })
  })

  it('offers only active accounts, and no links for income', async () => {
    await renderPage(fakes([]))
    expect([...(field('Account') as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Bank', 'Dollars'])
    await userEvent.click(within(form()).getByLabelText('Income'))
    expect(within(form()).queryByLabelText('Link')).not.toBeInTheDocument()
  })

  it.each([
    ['', '100', 'Rent', '', 'Enter a name.'],
    ['Rent', '', 'Rent', '', 'Enter an amount.'],
    ['Rent', '0', 'Rent', '', 'Enter an amount greater than 0.'],
    ['Rent', '100', '', '', 'Pick a category.'],
    ['Rent', '100', 'Rent', '2026-12-01', 'The end date is before the start.'],
  ])('validates: name "%s", amount "%s", category "%s", ends "%s"', async (name, amount, cat, ends, message) => {
    const { added } = await renderPage(fakes([]))
    if (name) await userEvent.type(field('Name'), name)
    if (amount) await userEvent.type(field('Amount'), amount)
    if (cat) await userEvent.selectOptions(field('Category'), cat)
    if (ends) await userEvent.type(field('Ends (optional)'), ends)
    await userEvent.click(within(form()).getByRole('button', { name: 'Add' }))
    expect(await within(form()).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('asks for an account first, since every item moves money in or out of one', async () => {
    await renderPage(fakes([], []))
    expect(await screen.findByText(/Add an account/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Setup' })).toHaveAttribute('href', '/finances/setup')
    expect(screen.queryByRole('form', { name: 'New recurring item' })).not.toBeInTheDocument()
  })

  describe('managing an item', () => {
    const row = (name: string) => screen.getByRole('listitem', { name })
    const editor = (name: string) => screen.getByRole('form', { name: `Edit ${name}` })

    it('edits an item in place, starting from what it has', async () => {
      const { updated } = await renderPage()
      await userEvent.click(within(row('Rent')).getByRole('button', { name: 'Edit Rent' }))
      const edit = editor('Rent')
      expect(within(edit).getByLabelText('Name')).toHaveValue('Rent')
      expect(within(edit).getByLabelText('Amount')).toHaveValue('250000.00')
      expect(within(edit).getByLabelText('Category')).toHaveValue('cat-rent')
      expect(within(edit).getByLabelText('Starts')).toHaveValue('2026-12-01')
      await userEvent.clear(within(edit).getByLabelText('Amount'))
      await userEvent.type(within(edit).getByLabelText('Amount'), '275000')
      await userEvent.click(within(edit).getByRole('button', { name: 'Save' }))
      expect(updated).toEqual([['rec-rent', {
        name: 'Rent', kind: 'expense', amount: '275000.00', currency: 'CRC', account_id: 'acc-bank', to_account_id: null, category_id: 'cat-rent',
        debt_id: null, goal_id: null, freq: 'months', every: 1, starts_on: '2026-12-01', ends_on: null,
      }]])
      expect(await screen.findByRole('listitem', { name: 'Rent' })).toHaveTextContent(/CRC\s275,000\.00/)
      expect(screen.queryByRole('form', { name: 'Edit Rent' })).not.toBeInTheDocument()
    })

    it('keeps the link and an archived account when editing', async () => {
      const { updated } = await renderPage(fakes([item({ name: 'Car loan', account_id: 'acc-old', category_id: 'cat-car', debt_id: 'debt-car' })]))
      await userEvent.click(screen.getByRole('button', { name: 'Edit Car loan' }))
      const edit = editor('Car loan')
      expect(within(edit).getByLabelText('Account')).toHaveValue('acc-old')
      expect(within(edit).getByLabelText('Link')).toHaveValue('debt:debt-car')
      await userEvent.click(within(edit).getByRole('button', { name: 'Save' }))
      expect(updated[0]?.[1]).toMatchObject({ account_id: 'acc-old', debt_id: 'debt-car' })
    })

    it('edits a transfer, keeping where the money goes', async () => {
      const { updated } = await renderPage(fakes([
        item({ id: 'rec-save', name: 'Savings', kind: 'transfer', amount: '50000.00', category_id: null, to_account_id: 'acc-usd' }),
      ]))
      await userEvent.click(screen.getByRole('button', { name: 'Edit Savings' }))
      const edit = editor('Savings')
      expect(within(edit).getByLabelText('Transfer')).toBeChecked()
      expect(within(edit).getByLabelText('To')).toHaveValue('acc-usd')
      await userEvent.click(within(edit).getByRole('button', { name: 'Save' }))
      expect(updated[0]?.[1]).toMatchObject({ kind: 'transfer', to_account_id: 'acc-usd', category_id: null })
    })

    it('cancels an edit without saving', async () => {
      const { updated } = await renderPage()
      await userEvent.click(screen.getByRole('button', { name: 'Edit Rent' }))
      await userEvent.click(within(editor('Rent')).getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('form', { name: 'Edit Rent' })).not.toBeInTheDocument()
      expect(updated).toHaveLength(0)
    })

    it('pauses and resumes an item', async () => {
      const { paused } = await renderPage()
      await userEvent.click(screen.getByRole('button', { name: 'Pause Rent' }))
      expect(await screen.findByRole('button', { name: 'Resume Rent' })).toBeInTheDocument()
      expect(row('Rent')).toHaveTextContent('· Paused')
      await userEvent.click(screen.getByRole('button', { name: 'Resume Rent' }))
      expect(await screen.findByRole('button', { name: 'Pause Rent' })).toBeInTheDocument()
      expect(paused).toEqual([['rec-rent', true], ['rec-rent', false]])
    })

    it('deletes only after confirming, and says past transactions stay', async () => {
      const { removed } = await renderPage()
      await userEvent.click(screen.getByRole('button', { name: 'Delete Rent' }))
      expect(row('Rent')).toHaveTextContent('Transactions already recorded stay.')
      await userEvent.click(within(row('Rent')).getByRole('button', { name: 'Cancel' }))
      expect(removed).toHaveLength(0)
      await userEvent.click(screen.getByRole('button', { name: 'Delete Rent' }))
      await userEvent.click(within(row('Rent')).getByRole('button', { name: 'Confirm delete' }))
      expect(await screen.findByText(/No recurring items yet/)).toBeInTheDocument()
      expect(removed).toEqual(['rec-rent'])
    })
  })
})
