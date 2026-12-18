import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Account } from '../data/accounts-repo'
import type { FxRate } from '../data/rates-repo'
import type { NewTransfer, Transfer } from '../data/transfers-repo'
import { TransfersCard } from './TransfersCard'

const accounts: Account[] = [
  { id: 'a-crc', name: 'BAC Colones', currency: 'CRC', kind: 'checking', archived_at: null },
  { id: 'a-sav', name: 'Ahorros', currency: 'CRC', kind: 'savings', archived_at: null },
  { id: 'a-usd', name: 'BAC Dólares', currency: 'USD', kind: 'savings', archived_at: null },
  { id: 'a-old', name: 'Old', currency: 'CRC', kind: 'cash', archived_at: '2026-01-01T00:00:00Z' },
]
const rates: FxRate[] = [{ id: 'r1', currency: 'CRC', quote: '520', valid_from: '2026-12-01' }]
const transfer: Transfer = {
  id: 't1', occurred_on: '2026-12-10', amount: '52000.00', currency: 'CRC', to_amount: '100.00',
  account_id: 'a-crc', to_account_id: 'a-usd', note: null,
}

function renderCard(over: { accounts?: Account[]; transfers?: Transfer[] } = {}) {
  const added: NewTransfer[] = []
  const deleted: string[] = []
  render(
    <TransfersCard
      accounts={over.accounts ?? accounts}
      transfers={over.transfers ?? [transfer]}
      rates={rates}
      base="USD"
      today="2026-12-18"
      onAdd={async (t) => {
        added.push(t)
      }}
      onDelete={async (id) => {
        deleted.push(id)
      }}
    />,
  )
  return { added, deleted, card: screen.getByRole('region', { name: 'Transfers' }) }
}

const open = async (card: HTMLElement) => {
  await userEvent.click(within(card).getByRole('button', { name: 'New transfer' }))
  return within(card).getByRole('form', { name: 'New transfer' })
}

describe('TransfersCard', () => {
  it("lists the month's transfers with what left and what arrived", () => {
    const { card } = renderCard()
    const row = within(card).getByRole('listitem', { name: 'BAC Colones to BAC Dólares' })
    expect(row).toHaveTextContent('2026-12-10')
    expect(row).toHaveTextContent(/CRC\s52,000\.00 → \$100\.00/)
  })

  it('moves money between two accounts in the same currency with one amount', async () => {
    const { card, added } = renderCard({ transfers: [] })
    expect(within(card).getByText('No transfers this month.')).toBeInTheDocument()
    const form = await open(card)
    expect([...(within(form).getByLabelText('From') as HTMLSelectElement).options].map((o) => o.text))
      .toEqual(['BAC Colones', 'Ahorros', 'BAC Dólares'])
    await userEvent.selectOptions(within(form).getByLabelText('To'), 'Ahorros')
    await userEvent.type(within(form).getByLabelText('Amount'), '50,000')
    expect(within(form).queryByLabelText('Arrived')).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Save transfer' }))
    expect(added).toEqual([{
      occurred_on: '2026-12-18', amount: '50000.00', currency: 'CRC', to_amount: '50000.00', fx_quote: '520',
      account_id: 'a-crc', to_account_id: 'a-sav', note: null,
    }])
  })

  it('records both amounts between currencies', async () => {
    const { card, added } = renderCard()
    const form = await open(card)
    await userEvent.selectOptions(within(form).getByLabelText('To'), 'BAC Dólares')
    await userEvent.type(within(form).getByLabelText('Amount'), '52000')
    expect(form).toHaveTextContent('CRC from BAC Colones')
    await userEvent.type(within(form).getByLabelText('Arrived'), '100')
    expect(form).toHaveTextContent('USD in BAC Dólares')
    await userEvent.type(within(form).getByLabelText('Note'), 'dollars for the trip')
    await userEvent.click(within(form).getByRole('button', { name: 'Save transfer' }))
    expect(added[0]).toMatchObject({ amount: '52000.00', currency: 'CRC', to_amount: '100.00', to_account_id: 'a-usd', note: 'dollars for the trip' })
  })

  it.each([
    ['BAC Colones', '100', '', 'Pick two different accounts.'],
    ['Ahorros', '', '', 'Enter an amount.'],
    ['BAC Dólares', '52000', '', 'Enter the amount that arrived.'],
  ])('validates: to %s, amount "%s", arrived "%s"', async (to, amount, arrived, message) => {
    const { card, added } = renderCard()
    const form = await open(card)
    await userEvent.selectOptions(within(form).getByLabelText('To'), to)
    if (amount) await userEvent.type(within(form).getByLabelText('Amount'), amount)
    if (arrived) await userEvent.type(within(form).getByLabelText('Arrived'), arrived)
    await userEvent.click(within(form).getByRole('button', { name: 'Save transfer' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('closes the form after saving or cancelling', async () => {
    const { card } = renderCard()
    let form = await open(card)
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(within(card).queryByRole('form')).not.toBeInTheDocument()
    form = await open(card)
    await userEvent.selectOptions(within(form).getByLabelText('To'), 'Ahorros')
    await userEvent.type(within(form).getByLabelText('Amount'), '10')
    await userEvent.click(within(form).getByRole('button', { name: 'Save transfer' }))
    expect(await within(card).findByRole('button', { name: 'New transfer' })).toBeInTheDocument()
  })

  it('deletes a transfer only after confirming', async () => {
    const { card, deleted } = renderCard()
    const row = within(card).getByRole('listitem', { name: 'BAC Colones to BAC Dólares' })
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(row).getByRole('button', { name: 'Cancel' }))
    expect(deleted).toHaveLength(0)
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(row).getByRole('button', { name: 'Confirm delete' }))
    expect(deleted).toEqual(['t1'])
  })

  it('needs two active accounts to move money between', () => {
    const { card } = renderCard({ accounts: [accounts[0]!, accounts[3]!], transfers: [] })
    expect(card).toHaveTextContent('Add a second account in Setup to move money between accounts.')
    expect(within(card).queryByRole('button', { name: 'New transfer' })).not.toBeInTheDocument()
  })
})
