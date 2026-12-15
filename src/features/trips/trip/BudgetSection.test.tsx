import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { TripBudgetRow } from '../data/trips-repo'
import { BudgetSection } from './BudgetSection'

const categories = [
  { id: 'c-lodging', name: 'Lodging' },
  { id: 'c-food', name: 'Food' },
  { id: 'c-transport', name: 'Transport' },
]

function renderSection(rows: TripBudgetRow[], totals = { planned: '0', actual: '0' }) {
  const onSet = vi.fn(async () => {})
  render(<BudgetSection currency="USD" rows={rows} categories={categories} totals={totals} onSet={onSet} />)
  return { onSet, region: screen.getByRole('region', { name: 'Budget' }) }
}

describe('BudgetSection', () => {
  it('starts empty and explains what the budget is for', () => {
    const { region } = renderSection([])
    expect(region).toHaveTextContent('No budget yet. Plan what you expect to spend per category.')
    expect(within(region).queryByRole('meter', { name: 'Trip budget' })).not.toBeInTheDocument()
  })

  it('shows spent against planned per category and for the whole trip', () => {
    const { region } = renderSection(
      [
        { category_id: 'c-food', category_name: 'Food', planned: '300.00', actual: '120.50' },
        { category_id: 'c-lodging', category_name: 'Lodging', planned: '900.00', actual: '0' },
      ],
      { planned: '1200.00', actual: '120.50' },
    )
    expect(within(region).getByText('$120.50 spent of $1,200.00 planned')).toBeInTheDocument()
    expect(within(region).getByRole('meter', { name: 'Trip budget' })).toHaveAttribute('aria-valuenow', String(120.5 / 1200))
    expect(within(region).getByRole('meter', { name: 'Food' })).toHaveAttribute('aria-valuetext', '$120.50 of $300.00')
    expect(within(region).getByLabelText('Planned for Lodging')).toHaveValue('900.00')
    expect(within(region).queryByText(/Over budget/)).not.toBeInTheDocument()
  })

  it('flags a category and the trip when spending passes the plan, and an expense with no plan', () => {
    const { region } = renderSection(
      [
        { category_id: 'c-food', category_name: 'Food', planned: '100.00', actual: '150.00' },
        { category_id: 'c-transport', category_name: 'Transport', planned: '0', actual: '40.00' },
      ],
      { planned: '100.00', actual: '190.00' },
    )
    const food = within(region).getByRole('group', { name: 'Food' })
    expect(within(food).getByText('Over plan')).toBeInTheDocument()
    expect(within(region).getByRole('group', { name: 'Transport' })).toHaveTextContent('Not planned')
    expect(within(region).getByText('Over budget')).toBeInTheDocument()
  })

  it('saves a new planned amount on blur, and clearing it removes the line', async () => {
    const { region, onSet } = renderSection([{ category_id: 'c-food', category_name: 'Food', planned: '300.00', actual: '0' }])
    const input = within(region).getByLabelText('Planned for Food')
    await userEvent.clear(input)
    await userEvent.type(input, '350{Enter}')
    expect(onSet).toHaveBeenLastCalledWith('c-food', '350.00')

    await userEvent.clear(input)
    await userEvent.tab()
    expect(onSet).toHaveBeenLastCalledWith('c-food', '0.00')
  })

  it('rejects a negative planned amount', async () => {
    const { region, onSet } = renderSection([{ category_id: 'c-food', category_name: 'Food', planned: '300.00', actual: '0' }])
    const input = within(region).getByLabelText('Planned for Food')
    await userEvent.clear(input)
    await userEvent.type(input, '-5{Enter}')
    expect(within(region).getByRole('alert')).toHaveTextContent("Food: Planned amounts can't be negative.")
    expect(onSet).not.toHaveBeenCalled()
  })

  it('adds a category that is not in the budget yet', async () => {
    const { region, onSet } = renderSection([{ category_id: 'c-food', category_name: 'Food', planned: '300.00', actual: '0' }])
    const form = within(region).getByRole('form', { name: 'Add to budget' })
    const options = within(within(form).getByLabelText('Category')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Choose…', 'Lodging', 'Transport'])

    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Pick a category.')

    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'Lodging')
    await userEvent.type(within(form).getByLabelText('Planned amount'), '0')
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter an amount greater than 0.')

    await userEvent.clear(within(form).getByLabelText('Planned amount'))
    await userEvent.type(within(form).getByLabelText('Planned amount'), '1,250.5')
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))
    expect(onSet).toHaveBeenCalledWith('c-lodging', '1250.50')
  })
})
