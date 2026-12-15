import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Account, AccountsRepo } from '../data/accounts-repo'
import type { RatesRepo } from '../data/rates-repo'
import { AccountsSection } from './AccountsSection'

function fakeRepo(): AccountsRepo {
  const accounts: Account[] = []
  let seq = 0
  return {
    load: async () => ({ bookId: 'book-1', accounts: structuredClone(accounts) }),
    add: async (_book, input) => {
      accounts.push({ id: `a-${++seq}`, archived_at: null, ...input })
    },
    update: async (id, patch) => {
      Object.assign(accounts.find((a) => a.id === id)!, patch)
    },
  }
}

const ratesRepo = (currencies: string[] = []): RatesRepo => ({
  load: async () => ({
    bookId: 'book-1',
    baseCurrency: 'USD',
    rates: currencies.map((currency, i) => ({ id: `r${i}`, currency, rate_to_base: '0.01', valid_from: '2026-12-01' })),
  }),
  add: async () => {},
})

async function renderSection(rated: string[] = []) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountsSection repo={fakeRepo()} rates={ratesRepo(rated)} />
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
