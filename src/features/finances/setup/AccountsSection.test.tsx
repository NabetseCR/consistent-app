import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Account, AccountBalance, AccountsRepo } from '../data/accounts-repo'
import type { BankRepo } from '../data/bank-repo'
import type { RatesRepo } from '../data/rates-repo'
import { AccountsSection } from './AccountsSection'

// Balances come from the account_balances view; with no movements, a balance is its opening one.
function fakeRepo(accounts: Account[] = [], balances: AccountBalance[] = []) {
  let seq = 0
  const opened: [string, { opening_balance: string; opening_on: string }][] = []
  const repo: AccountsRepo = {
    load: async () => ({ bookId: 'book-1', accounts: structuredClone(accounts) }),
    inBase: async () => {
      throw new Error('not used here')
    },
    add: async (_book, input) => {
      const id = `a-${++seq}`
      accounts.push({ id, archived_at: null, ...input })
      balances.push({ account_id: id, balance: '0.00', opening_balance: '0.00', opening_on: '2026-12-18' })
    },
    update: async (id, patch) => {
      Object.assign(accounts.find((a) => a.id === id)!, patch)
    },
    balances: async () => structuredClone(balances),
    setOpening: async (id, opening) => {
      opened.push([id, opening])
      Object.assign(balances.find((b) => b.account_id === id)!, opening, { balance: opening.opening_balance })
    },
  }
  return { repo, opened }
}

const ratesRepo = (currencies: string[] = []): RatesRepo => ({
  load: async () => ({
    bookId: 'book-1',
    baseCurrency: 'USD',
    rates: currencies.map((currency, i) => ({ id: `r${i}`, currency, quote: '100', valid_from: '2026-12-01' })),
  }),
  add: async () => {},
})

async function renderSection(rated: string[] = [], f = fakeRepo()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountsSection repo={f.repo} rates={ratesRepo(rated)} />
    </QueryClientProvider>,
  )
  await screen.findByLabelText('Account name') // loaded
  return screen.getByRole('region', { name: 'Accounts' })
}

async function addAccount(region: HTMLElement, name: string, currency: string, kind: string) {
  await userEvent.type(within(region).getByLabelText('Account name'), name)
  await userEvent.selectOptions(within(region).getByLabelText('Currency'), currency)
  await userEvent.selectOptions(within(region).getByLabelText('Type'), kind)
  await userEvent.click(within(region).getByRole('button', { name: 'Add account' }))
}

describe('AccountsSection', () => {
  it('starts empty and adds an account with its currency and type', async () => {
    const region = await renderSection()
    expect(within(region).getByText('No accounts yet.')).toBeInTheDocument()

    await addAccount(region, 'BAC Colones', 'CRC', 'savings')
    expect(await within(region).findByText('BAC Colones')).toBeInTheDocument()
    expect(within(region).getByText('Savings · CRC')).toBeInTheDocument()
  })

  it('offers the home and usual currencies, plus any with an exchange rate', async () => {
    const region = await renderSection(['JPY'])
    const options = within(within(region).getByLabelText('Currency')).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['USD', 'CRC', 'PHP', 'JPY'])
  })

  it('requires a name', async () => {
    const region = await renderSection()
    await userEvent.click(within(region).getByRole('button', { name: 'Add account' }))
    expect(await within(region).findByRole('alert')).toHaveTextContent('Enter a name.')
  })

  it('renames, archives and restores an account', async () => {
    const region = await renderSection()
    await addAccount(region, 'Cash', 'USD', 'cash')
    await userEvent.click(await within(region).findByRole('button', { name: 'Rename Cash' }))
    const input = within(region).getByLabelText('New name for Cash')
    await userEvent.clear(input)
    await userEvent.type(input, 'Wallet')
    await userEvent.click(within(region).getByRole('button', { name: 'Save' }))

    await userEvent.click(await within(region).findByRole('button', { name: 'Archive Wallet' }))
    await userEvent.click(await within(region).findByRole('button', { name: 'Restore Wallet' }))
    expect(await within(region).findByRole('button', { name: 'Archive Wallet' })).toBeInTheDocument()
  })
})

describe('AccountsSection balances', () => {
  const bac: Account = { id: 'a-bac', name: 'BAC', currency: 'CRC', kind: 'checking', archived_at: null }
  const card: Account = { id: 'a-card', name: 'Visa', currency: 'CRC', kind: 'credit', archived_at: null }
  const withBalances = () => fakeRepo([bac, card], [
    { account_id: 'a-bac', balance: '380000.00', opening_balance: '100000.00', opening_on: '2026-12-01' },
    { account_id: 'a-card', balance: '-35000.00', opening_balance: '0.00', opening_on: '2026-12-01' },
  ])
  const row = (region: HTMLElement, name: string) => within(region).getByRole('listitem', { name })

  it("shows each account's balance as SQL computes it, and what a card owes", async () => {
    const region = await renderSection([], withBalances())
    expect(await within(row(region, 'BAC')).findByText(/Balance CRC\s380,000\.00/)).toBeInTheDocument()
    expect(within(row(region, 'Visa')).getByText(/Owes CRC\s35,000\.00/)).toBeInTheDocument()
  })

  it('sets the balance the bank shows on a date', async () => {
    const f = withBalances()
    const region = await renderSection([], f)
    await userEvent.click(await within(region).findByRole('button', { name: 'Set balance of BAC' }))
    const form = within(region).getByRole('form', { name: 'Balance of BAC' })
    expect(within(form).getByLabelText('Balance')).toHaveValue('100000.00')
    expect(within(form).getByLabelText('On')).toHaveValue('2026-12-01')
    await userEvent.clear(within(form).getByLabelText('Balance'))
    await userEvent.type(within(form).getByLabelText('Balance'), '850,000')
    await userEvent.clear(within(form).getByLabelText('On'))
    await userEvent.type(within(form).getByLabelText('On'), '2026-12-15')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(f.opened).toEqual([['a-bac', { opening_balance: '850000.00', opening_on: '2026-12-15' }]])
    expect(await within(row(region, 'BAC')).findByText(/Balance CRC\s850,000\.00/)).toBeInTheDocument()
    expect(within(region).queryByRole('form', { name: 'Balance of BAC' })).not.toBeInTheDocument()
  })

  it('takes what a credit card owes and stores it as negative', async () => {
    const f = withBalances()
    const region = await renderSection([], f)
    await userEvent.click(await within(region).findByRole('button', { name: 'Set balance of Visa' }))
    const form = within(region).getByRole('form', { name: 'Balance of Visa' })
    await userEvent.clear(within(form).getByLabelText('Amount owed'))
    await userEvent.type(within(form).getByLabelText('Amount owed'), '35000')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(f.opened[0]?.[1]).toEqual({ opening_balance: '-35000.00', opening_on: '2026-12-01' })
  })

  it('needs a valid amount and a date, and can be cancelled', async () => {
    const f = withBalances()
    const region = await renderSection([], f)
    await userEvent.click(await within(region).findByRole('button', { name: 'Set balance of BAC' }))
    const form = within(region).getByRole('form', { name: 'Balance of BAC' })
    await userEvent.clear(within(form).getByLabelText('Balance'))
    await userEvent.type(within(form).getByLabelText('Balance'), 'abc')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toBeInTheDocument()
    await userEvent.clear(within(form).getByLabelText('Balance'))
    await userEvent.type(within(form).getByLabelText('Balance'), '1')
    await userEvent.clear(within(form).getByLabelText('On'))
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Pick the date of that balance.')
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(within(region).queryByRole('form', { name: 'Balance of BAC' })).not.toBeInTheDocument()
    expect(f.opened).toHaveLength(0)
  })

  it('starts a new account at zero', async () => {
    const region = await renderSection()
    await addAccount(region, 'Cash', 'USD', 'cash')
    expect(await within(row(region, 'Cash')).findByText(/Balance \$0\.00/)).toBeInTheDocument()
  })
})

describe('AccountsSection: bank emails', () => {
  async function renderWithBank(cards: { account_id: string; last4: string }[] = []) {
    const saved: [string, string, string[]][] = []
    const bank = {
      cards: async () => structuredClone(cards),
      setCards: async (_book: string, account: Account, codes: string[]) => {
        saved.push([account.id, account.currency, codes])
        cards.splice(0, cards.length, ...codes.map((last4) => ({ account_id: account.id, last4 })))
      },
    } as unknown as BankRepo
    const account: Account = { id: 'a-1', name: 'BAC', currency: 'CRC', kind: 'checking', archived_at: null }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountsSection repo={fakeRepo([account]).repo} rates={ratesRepo()} bank={bank} />
      </QueryClientProvider>,
    )
    return { saved, row: await screen.findByRole('listitem', { name: 'BAC' }) }
  }

  it('saves the digits and where SINPE Móvil arrives', async () => {
    const { saved, row } = await renderWithBank()
    await userEvent.click(within(row).getByRole('button', { name: 'Bank emails of BAC' }))
    await userEvent.type(within(row).getByLabelText('Last 4 digits'), '1234, 5678 1234')
    await userEvent.click(within(row).getByLabelText('Received SINPE Móvil arrives here'))
    await userEvent.click(within(row).getByRole('button', { name: 'Save' }))
    expect(saved).toEqual([['a-1', 'CRC', ['1234', '5678', 'sinpe']]])
    expect(await within(row).findByText('Bank emails: ••1234, ••5678, SINPE Móvil')).toBeInTheDocument()
  })

  it('refuses anything but 4 digits, so a full number is never stored', async () => {
    const { saved, row } = await renderWithBank([{ account_id: 'a-1', last4: '1234' }])
    await userEvent.click(within(row).getByRole('button', { name: 'Bank emails of BAC' }))
    const digits = within(row).getByLabelText('Last 4 digits')
    expect(digits).toHaveValue('1234')
    await userEvent.type(digits, '5')
    await userEvent.click(within(row).getByRole('button', { name: 'Save' }))
    expect(within(row).getByRole('alert')).toHaveTextContent('Enter only the last 4 digits, like 1234.')
    expect(saved).toEqual([])
  })
})
