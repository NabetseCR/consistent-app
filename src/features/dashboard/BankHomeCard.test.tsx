import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { BankRepo } from '@/features/finances/data/bank-repo'
import { BankHomeCard } from './BankHomeCard'

const renderCard = (toSort: number, waiting: number) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <p>Home</p>
        <BankHomeCard bank={{ load: async () => ({ toSort: Array(toSort).fill({}), waiting: Array(waiting).fill({}) }) } as unknown as BankRepo} />
      </QueryClientProvider>
    </MemoryRouter>,
  )

describe('BankHomeCard', () => {
  it('says what is left to do and where', async () => {
    renderCard(2, 1)
    const region = await screen.findByRole('region', { name: 'From your bank' })
    expect(region).toHaveTextContent('2 transactions need a category')
    expect(region).toHaveTextContent('1 email needs you')
    expect(within(region).getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/finances/transactions')
  })
  it('stays hidden when there is nothing', async () => {
    renderCard(0, 0)
    await screen.findByText('Home')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})
