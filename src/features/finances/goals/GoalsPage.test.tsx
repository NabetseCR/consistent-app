import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Goal, GoalsRepo, NewGoal, Withdrawal } from '../data/goals-repo'
import { GoalsPage } from './GoalsPage'

const goal = (over: Partial<Goal>): Goal => ({
  goal_id: 'g-trip', name: 'Trip', currency: 'USD', target_amount: '1000.00', target_date: '2027-06-01', archived_at: null,
  saved: '200.00', pct: '20.00', remaining: '800.00', monthly_needed: '133.33', ...over,
})

function fakes(goals: Goal[] = [goal({})]) {
  const added: NewGoal[] = []
  const withdrawn: { goalId: string; w: Withdrawal }[] = []
  const archived: string[] = []
  const repo: GoalsRepo = {
    load: async () => ({ bookId: 'book-1', goals: goals.filter((g) => !archived.includes(g.goal_id)) }),
    add: async (_book, g) => {
      added.push(g)
      goals.push(goal({ goal_id: `g-${added.length}`, name: g.name, currency: g.currency, target_amount: g.target_amount, saved: '0', pct: '0.00' }))
    },
    withdraw: async (_book, g, w) => {
      withdrawn.push({ goalId: g.goal_id, w })
    },
    archive: async (id) => {
      archived.push(id)
    },
  }
  return { repo, added, withdrawn, archived }
}

async function renderPage(f = fakes()) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <GoalsPage repo={f.repo} today="2026-12-13" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('form', { name: 'New goal' })
  return f
}

describe('GoalsPage', () => {
  it('shows progress in the goal currency and what to save each month', async () => {
    await renderPage()
    const trip = screen.getByRole('listitem', { name: 'Trip' })
    expect(trip).toHaveTextContent('$200.00 of $1,000.00')
    expect(trip).toHaveTextContent('20%')
    expect(trip).toHaveTextContent('Save $133.33 a month to reach it by June 2027')
    expect(within(trip).getByRole('meter', { name: 'Trip' })).toHaveAttribute('aria-valuetext', '$200.00 of $1,000.00')
    expect(screen.getByRole('link', { name: 'Transactions' })).toHaveAttribute('href', '/finances/transactions')
  })

  it('says when a goal is reached', async () => {
    await renderPage(fakes([goal({ saved: '1000.00', pct: '100.00', remaining: '0.00', monthly_needed: null })]))
    expect(screen.getByRole('listitem', { name: 'Trip' })).toHaveTextContent('Reached')
  })

  it('adds a goal', async () => {
    const { added } = await renderPage(fakes([]))
    expect(screen.getByText('No goals yet.')).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'New goal' })
    await userEvent.type(within(form).getByLabelText('Goal name'), 'Emergency fund')
    await userEvent.type(within(form).getByLabelText('Target amount'), '900,000')
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), 'CRC')
    await userEvent.type(within(form).getByLabelText('Target date'), '2027-12-01')
    await userEvent.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(added).toEqual([{ name: 'Emergency fund', target_amount: '900000.00', currency: 'CRC', target_date: '2027-12-01' }])
    expect(await screen.findByRole('listitem', { name: 'Emergency fund' })).toBeInTheDocument()
  })

  it('validates a new goal', async () => {
    const { added } = await renderPage(fakes([]))
    const form = screen.getByRole('form', { name: 'New goal' })
    await userEvent.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Enter a name.')
    await userEvent.type(within(form).getByLabelText('Goal name'), 'Trip')
    await userEvent.type(within(form).getByLabelText('Target amount'), '0')
    await userEvent.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Enter an amount greater than 0.')
    expect(added).toHaveLength(0)
  })

  it('withdraws money from a goal', async () => {
    const { withdrawn } = await renderPage()
    const trip = screen.getByRole('listitem', { name: 'Trip' })
    await userEvent.click(within(trip).getByRole('button', { name: 'Withdraw' }))
    await userEvent.type(within(trip).getByLabelText('Withdraw amount'), '50')
    await userEvent.click(within(trip).getByRole('button', { name: 'Confirm withdrawal' }))
    expect(withdrawn).toEqual([{ goalId: 'g-trip', w: { amount: '50.00', occurred_on: '2026-12-13', note: null } }])
  })

  it('archives a goal after confirming', async () => {
    const { archived } = await renderPage()
    const trip = screen.getByRole('listitem', { name: 'Trip' })
    await userEvent.click(within(trip).getByRole('button', { name: 'Archive' }))
    await userEvent.click(within(trip).getByRole('button', { name: 'Confirm archive' }))
    expect(archived).toEqual(['g-trip'])
    expect(await screen.findByText('No goals yet.')).toBeInTheDocument()
  })
})
