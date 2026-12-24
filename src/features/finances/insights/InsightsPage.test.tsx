import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { FinanceHealth, InsightsRepo } from '../data/insights-repo'
import { InsightsPage } from './InsightsPage'

const health = (over: Partial<FinanceHealth> = {}): FinanceHealth => ({
  base_currency: 'USD',
  balances_total: '1800.00',
  debts_total: '2900.00',
  net_worth: '-1100.00',
  unconverted: 0,
  income_month: '2000.00',
  kept_month: '500.00',
  savings_rate_month: '25.00',
  debt_paid_month: '300.00',
  debt_pct_month: '15.00',
  income_6m: '12000.00',
  kept_6m: '4200.00',
  savings_rate_6m: '35.00',
  debt_paid_6m: '1800.00',
  debt_pct_6m: '15.00',
  liquid: '2000.00',
  monthly_spending: '1300.00',
  emergency_months: '1.5',
  ...over,
})

function renderPage(repo: InsightsRepo) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <InsightsPage repo={repo} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

describe('InsightsPage', () => {
  it('shows net worth, savings rate, emergency fund and debt load in words', async () => {
    renderPage({ health: async () => health() })

    const net = await screen.findByRole('region', { name: 'Net worth' })
    expect(net).toHaveTextContent('-$1,100.00')
    expect(net).toHaveTextContent('Accounts $1,800.00 minus debts $2,900.00')

    const savings = screen.getByRole('region', { name: 'Savings rate' })
    expect(savings).toHaveTextContent('This month 25% · you kept $500.00 of $2,000.00')
    expect(savings).toHaveTextContent('Last 6 months 35% · you kept $4,200.00 of $12,000.00')
    expect(savings).toHaveTextContent('A common guide is 20% or more.')

    const fund = screen.getByRole('region', { name: 'Emergency fund' })
    expect(fund).toHaveTextContent('1.5 months of spending')
    expect(fund).toHaveTextContent('$2,000.00 in cash, checking and savings; you spend about $1,300.00 a month.')
    expect(fund).toHaveTextContent('A common guide is 3 to 6 months.')

    const debt = screen.getByRole('region', { name: 'Debt payments' })
    expect(debt).toHaveTextContent('This month 15% of income · $300.00')
    expect(debt).toHaveTextContent('Last 6 months 15% of income · $1,800.00')
  })

  it('says why a number is missing instead of showing a rate of nothing', async () => {
    renderPage({
      health: async () =>
        health({
          unconverted: 1,
          income_month: '0.00', kept_month: '-40.00', savings_rate_month: null, debt_paid_month: '0.00', debt_pct_month: null,
          income_6m: '0.00', kept_6m: '0.00', savings_rate_6m: null, debt_paid_6m: '0.00', debt_pct_6m: null,
          monthly_spending: '0.00', emergency_months: null,
        }),
    })

    expect(await screen.findByRole('status')).toHaveTextContent(
      '1 account or debt has no exchange rate yet, so it is not in net worth.',
    )
    expect(screen.getByRole('region', { name: 'Savings rate' })).toHaveTextContent('This month no income yet')
    expect(screen.getByRole('region', { name: 'Savings rate' })).toHaveTextContent('Last 6 months no income yet')
    expect(screen.getByRole('region', { name: 'Emergency fund' })).toHaveTextContent(
      'Not enough spending in the last 6 months to tell.',
    )
    expect(screen.getByRole('region', { name: 'Debt payments' })).toHaveTextContent('This month no income yet')
  })

  it('keeps the heading and says so when loading fails', async () => {
    renderPage({ health: async () => { throw new Error('boom') } })
    expect(screen.getByRole('heading', { level: 2, name: 'Insights' })).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your insights.')
  })
})
