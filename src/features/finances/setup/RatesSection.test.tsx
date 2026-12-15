import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { FxRate, RatesRepo } from '../data/rates-repo'
import { RatesSection } from './RatesSection'

function fakeRepo() {
  const rates: FxRate[] = []
  const repo: RatesRepo = {
    load: async () => ({ bookId: 'book-1', baseCurrency: 'USD', rates: structuredClone(rates) }),
    add: async (_book, input) => {
      if (rates.some((r) => r.currency === input.currency && r.valid_from === input.valid_from))
        throw new Error('There is already a rate for that currency and date.')
      rates.unshift({ id: `r-${rates.length + 1}`, ...input })
    },
  }
  return { repo, rates }
}

async function renderSection(repo: RatesRepo) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RatesSection repo={repo} />
    </QueryClientProvider>,
  )
  await screen.findByLabelText('Rate')
  return screen.getByRole('region', { name: 'Exchange rates' })
}

async function addRate(region: HTMLElement, currency: string, quote: string, date: string) {
  await userEvent.clear(within(region).getByLabelText('Rate currency'))
  await userEvent.type(within(region).getByLabelText('Rate currency'), currency)
  await userEvent.clear(within(region).getByLabelText('Rate'))
  await userEvent.type(within(region).getByLabelText('Rate'), quote)
  await userEvent.clear(within(region).getByLabelText('Valid from'))
  await userEvent.type(within(region).getByLabelText('Valid from'), date)
  await userEvent.click(within(region).getByRole('button', { name: 'Add rate' }))
}

describe('RatesSection', () => {
  it('suggests real currency codes other than the home currency', async () => {
    const region = await renderSection(fakeRepo().repo)
    const suggestions = [...document.querySelectorAll('#rate-currencies option')].map((o) => o.getAttribute('value'))
    expect(suggestions).toEqual(expect.arrayContaining(['CRC', 'PHP', 'JPY', 'EUR']))
    expect(suggestions).not.toContain('USD')
    expect(region).toHaveTextContent('1 USD =')
  })

  it('adds a rate for any currency, typed in any case', async () => {
    const { repo, rates } = fakeRepo()
    const region = await renderSection(repo)
    await addRate(region, 'jpy', '150', '2026-12-15')
    expect(rates[0]).toMatchObject({ currency: 'JPY', valid_from: '2026-12-15' })
    // Stored as 1 JPY = 0.006667 USD (6 places), so the quote reads back as 149.99.
    expect(await within(region).findByText('1 USD ≈ 149.99 JPY')).toBeInTheDocument()
  })

  it('rejects a code that is not a currency', async () => {
    const { repo, rates } = fakeRepo()
    const region = await renderSection(repo)
    await addRate(region, 'ZZZ', '1', '2026-12-15')
    expect(await within(region).findByRole('alert')).toHaveTextContent('Enter a currency code, like JPY or EUR.')
    expect(rates).toEqual([])
  })

  it('rejects a rate for the home currency itself', async () => {
    const region = await renderSection(fakeRepo().repo)
    await addRate(region, 'USD', '1', '2026-12-15')
    expect(await within(region).findByRole('alert')).toHaveTextContent('USD is your home currency. Pick another one.')
  })

  it('stores the inverted rate exactly and shows the quote back', async () => {
    const { repo, rates } = fakeRepo()
    const region = await renderSection(repo)
    await addRate(region, 'CRC', '520', '2026-12-13')
    expect(rates[0]).toMatchObject({ currency: 'CRC', rate_to_base: '0.001923', valid_from: '2026-12-13' })
    expect(await within(region).findByText('1 USD ≈ 520.02 CRC')).toBeInTheDocument()
    expect(within(region).getByText('from 2026-12-13')).toBeInTheDocument()
  })

  it.each(['0', 'abc', '-5'])('rejects the rate %j', async (quote) => {
    const region = await renderSection(fakeRepo().repo)
    await addRate(region, 'PHP', quote, '2026-12-13')
    expect(await within(region).findByRole('alert')).toHaveTextContent('Enter a rate greater than 0, like 520 or 58.5.')
  })

  it('reports a second rate for the same currency and date', async () => {
    const region = await renderSection(fakeRepo().repo)
    await addRate(region, 'CRC', '520', '2026-12-13')
    await within(region).findByText('1 USD ≈ 520.02 CRC')
    await addRate(region, 'CRC', '515', '2026-12-13')
    expect(await within(region).findByRole('alert')).toHaveTextContent('already a rate')
  })
})
