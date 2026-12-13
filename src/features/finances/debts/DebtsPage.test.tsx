import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Debt, DebtsRepo, NewDebt } from '../data/debts-repo'
import { DebtsPage } from './DebtsPage'

const debt = (over: Partial<Debt>): Debt => ({
  debt_id: 'd-car', name: 'Car loan', kind: 'loan', currency: 'CRC', starting_balance: '5000000.00', installment_amount: '200000.00',
  starts_on: '2026-01-01', archived_at: null, paid: '300000.00', remaining: '4700000.00', installments_left: 24, ...over,
})

function fakes(debts: Debt[] = [debt({})]) {
  const added: NewDebt[] = []
  const archived: string[] = []
  const repo: DebtsRepo = {
    load: async () => ({ bookId: 'book-1', debts: debts.filter((d) => !archived.includes(d.debt_id)) }),
    add: async (_book, d) => {
      added.push(d)
      debts.push(debt({ debt_id: `d-${added.length}`, name: d.name, kind: d.kind, currency: d.currency, paid: '0', remaining: d.starting_balance }))
    },
    archive: async (id) => {
      archived.push(id)
    },
  }
  return { repo, added, archived }
}

async function renderPage(f = fakes()) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <DebtsPage repo={f.repo} today="2026-12-13" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('form', { name: 'New debt' })
  return f
}

describe('DebtsPage', () => {
  it('shows what is left, what is paid and the installments left, in the debt currency', async () => {
    await renderPage()
    const car = screen.getByRole('listitem', { name: 'Car loan' })
    expect(car).toHaveTextContent(/CRC\s4,700,000\.00 left of CRC\s5,000,000\.00/)
    expect(car).toHaveTextContent('Loan · 24 installments left')
    expect(within(car).getByRole('meter', { name: 'Car loan' })).toHaveAttribute('aria-valuetext', expect.stringMatching(/paid of/))
    expect(screen.getByRole('link', { name: 'Transactions' })).toHaveAttribute('href', '/finances/transactions')
  })

  it('says when a debt is paid off', async () => {
    await renderPage(fakes([debt({ paid: '5000000.00', remaining: '0.00', installments_left: 0 })]))
    expect(screen.getByRole('listitem', { name: 'Car loan' })).toHaveTextContent('Paid off')
  })

  it('adds a debt with an optional installment', async () => {
    const { added } = await renderPage(fakes([]))
    expect(screen.getByText('No debts. Nice.')).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'New debt' })
    await userEvent.type(within(form).getByLabelText('Debt name'), 'Visa')
    await userEvent.selectOptions(within(form).getByLabelText('Type'), 'Card')
    await userEvent.type(within(form).getByLabelText('Balance'), '1,250.50')
    await userEvent.type(within(form).getByLabelText('Since'), '2026-11-01')
    await userEvent.click(within(form).getByRole('button', { name: 'Add debt' }))
    expect(added).toEqual([
      { name: 'Visa', kind: 'card', starting_balance: '1250.50', currency: 'USD', starts_on: '2026-11-01', installment_amount: null },
    ])
    expect(await screen.findByRole('listitem', { name: 'Visa' })).toBeInTheDocument()
  })

  it('validates a new debt', async () => {
    const { added } = await renderPage(fakes([]))
    const form = screen.getByRole('form', { name: 'New debt' })
    await userEvent.type(within(form).getByLabelText('Debt name'), 'Loan')
    await userEvent.type(within(form).getByLabelText('Balance'), '1000')
    await userEvent.type(within(form).getByLabelText('Monthly installment (optional)'), '-5')
    await userEvent.click(within(form).getByRole('button', { name: 'Add debt' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Installment: Amounts are positive.')
    expect(added).toHaveLength(0)
  })

  it('archives a debt after confirming', async () => {
    const { archived } = await renderPage()
    const car = screen.getByRole('listitem', { name: 'Car loan' })
    await userEvent.click(within(car).getByRole('button', { name: 'Archive' }))
    await userEvent.click(within(car).getByRole('button', { name: 'Confirm archive' }))
    expect(archived).toEqual(['d-car'])
    expect(await screen.findByText('No debts. Nice.')).toBeInTheDocument()
  })
})
