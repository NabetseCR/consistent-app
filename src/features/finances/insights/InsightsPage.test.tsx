import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { BucketShare, Distribution, FinanceHealth, InsightsRepo, ProjectionMonth, TopCategory } from '../data/insights-repo'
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

const bucket = (over: Partial<BucketShare>): BucketShare => ({
  bucket_id: 'b-needs', name: 'Needs', kind: 'needs', target_pct: '50.00', spent: '3300.00', spent_pct: '55.0', income: '6000.00', ...over,
})
const category = (over: Partial<TopCategory>): TopCategory => ({
  category_id: 'c-rent', name: 'Rent', bucket: 'Needs', spent: '2400.00', share_pct: '66.7', total_spent: '3600.00', rank: 1, ...over,
})
const distribution = (over: Partial<Distribution> = {}): Distribution => ({
  baseCurrency: 'USD',
  buckets: [
    bucket({}),
    bucket({ bucket_id: 'b-wants', name: 'Wants', kind: 'wants', target_pct: '30.00', spent: '300.00', spent_pct: '5.0' }),
    bucket({ bucket_id: 'b-savings', name: 'Savings', kind: 'savings', target_pct: '20.00', spent: '600.00', spent_pct: '10.0' }),
    bucket({ bucket_id: 'b-income', name: 'Income', kind: 'other', target_pct: '0.00', spent: '0.00', spent_pct: '0.0' }),
  ],
  top: [category({}), category({ category_id: 'c-food', name: 'Food', spent: '900.00', share_pct: '25.0', rank: 2 })],
  ...over,
})

const projMonth = (over: Partial<ProjectionMonth>): ProjectionMonth => ({
  month: '2026-12-01', income: '0.00', outflow: '0.00', net: '0.00', balance: '1000.00', start_balance: '1000.00', unconverted: 0, ...over,
})
const projection = (): ProjectionMonth[] => [
  projMonth({}),
  projMonth({ month: '2027-01-01', income: '2000.00', outflow: '3040.00', net: '-1040.00', balance: '-40.00' }),
  projMonth({ month: '2027-02-01', income: '2000.00', outflow: '810.00', net: '1190.00', balance: '1150.00' }),
]

const repoWith = (over: Partial<InsightsRepo> = {}): InsightsRepo => ({
  health: async () => health(),
  distribution: async () => distribution(),
  projection: async () => ({ baseCurrency: 'USD', months: projection() }),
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
    renderPage(repoWith())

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
    renderPage(repoWith({
      health: async () =>
        health({
          unconverted: 1,
          income_month: '0.00', kept_month: '-40.00', savings_rate_month: null, debt_paid_month: '0.00', debt_pct_month: null,
          income_6m: '0.00', kept_6m: '0.00', savings_rate_6m: null, debt_paid_6m: '0.00', debt_pct_6m: null,
          monthly_spending: '0.00', emergency_months: null,
        }),
    }))

    expect(within(await screen.findByRole('region', { name: 'Net worth' })).getByRole('status')).toHaveTextContent(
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
    renderPage(repoWith({ health: async () => { throw new Error('boom') } }))
    expect(screen.getByRole('heading', { level: 2, name: 'Insights' })).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your insights.')
  })

  it('compares each bucket with its target over six months and ranks the top categories', async () => {
    renderPage(repoWith())

    const buckets = await screen.findByRole('list', { name: 'Spending by bucket' })
    expect(within(buckets).getByRole('listitem', { name: 'Needs' })).toHaveTextContent('Needs$3,300.0055% of income · target 50% · over target')
    expect(within(buckets).getByRole('listitem', { name: 'Wants' })).toHaveTextContent('Wants$300.005% of income · target 30% · within target')
    expect(within(buckets).getByRole('listitem', { name: 'Savings' })).toHaveTextContent('10% of income · target 20% · below target')
    expect(within(buckets).queryByRole('listitem', { name: 'Income' })).not.toBeInTheDocument()

    const top = screen.getByRole('list', { name: 'Top categories' })
    expect(within(top).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Rent · Needs$2,400.00 · 66.7% of spending',
      'Food · Needs$900.00 · 25% of spending',
    ])
    expect(screen.getByRole('region', { name: 'Where it went' })).toHaveTextContent('Last 6 complete months · $3,600.00 spent of $6,000.00 income')
  })

  it('says when there is no spending to show yet', async () => {
    renderPage(repoWith({
      distribution: async () =>
        distribution({ buckets: [bucket({ spent: '0.00', spent_pct: null, income: '0.00' })], top: [] }),
    }))
    const where = await screen.findByRole('region', { name: 'Where it went' })
    expect(where).toHaveTextContent('No spending in the last 6 complete months yet.')
  })

  it('projects the balance month by month from recurring items and warns when it goes below zero', async () => {
    renderPage(repoWith())
    const ahead = await screen.findByRole('region', { name: 'Balance ahead' })
    expect(ahead).toHaveTextContent('By the end of February 2027 $1,150.00, from $1,000.00 today, with your recurring items.')
    expect(within(ahead).getByRole('status')).toHaveTextContent('Your balance goes below zero in January 2027.')
    expect(within(ahead).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Rest of December 2026$1,000.00$0.00 in · $0.00 out',
      'January 2027-$40.00$2,000.00 in · $3,040.00 out',
      'February 2027$1,150.00$2,000.00 in · $810.00 out',
    ])
  })

  it('points to Recurring when nothing repeats yet', async () => {
    renderPage(repoWith({ projection: async () => ({ baseCurrency: 'USD', months: [projMonth({}), projMonth({ month: '2027-01-01' })] }) }))
    const ahead = await screen.findByRole('region', { name: 'Balance ahead' })
    expect(ahead).toHaveTextContent('No recurring items to project yet.')
    expect(within(ahead).getByRole('link', { name: 'Add them in Recurring' })).toHaveAttribute('href', '/finances/recurring')
  })
})
