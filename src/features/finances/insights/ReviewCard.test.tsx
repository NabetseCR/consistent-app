import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ReviewsRepo, SavedReview } from '../data/reviews-repo'
import type { Review } from './review'
import { ReviewCard } from './ReviewCard'

const review: Review = {
  status: 'watch', headline: 'Spending is above plan', summary: 'You kept less than usual.', wins: ['Debt is falling'],
  concerns: ['Food is over budget'], actions: [{ title: 'Cap Food at 300', why: 'It is 50 over.' }],
}

async function renderCard(saved: SavedReview | null = null) {
  let latest = saved
  const repo: ReviewsRepo = {
    latest: async () => latest,
    save: async (r) => { latest = { created_at: '2026-12-31T15:00:00Z', review: r } },
  }
  const prompt = vi.fn((previous: SavedReview | null) => `PROMPT ${previous?.review.headline ?? 'first'}`)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewCard repo={repo} prompt={prompt} />
    </QueryClientProvider>,
  )
  return within(await screen.findByRole('region', { name: 'Smart analysis' }))
}

describe('ReviewCard', () => {
  it('copies the prompt', async () => {
    const user = userEvent.setup()
    const card = await renderCard({ created_at: '2026-12-01T10:00:00Z', review })
    await user.click(await card.findByRole('button', { name: 'Copy prompt' }))
    expect(await navigator.clipboard.readText()).toBe('PROMPT Spending is above plan')
    expect(card.getByRole('status')).toHaveTextContent('Copied. Paste it in a Claude chat')
  })

  it('shows the prompt to copy by hand when the phone does not allow it', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    const card = await renderCard()
    await user.click(await card.findByRole('button', { name: 'Copy prompt' }))
    expect(await card.findByLabelText('Prompt')).toHaveValue('PROMPT first')
  })

  it('shows the pasted reply', async () => {
    const card = await renderCard()
    await userEvent.click(await card.findByRole('button', { name: 'Paste reply' }))
    await userEvent.click(card.getByLabelText('Claude’s reply'))
    await userEvent.paste(JSON.stringify(review))
    await userEvent.click(card.getByRole('button', { name: 'Show analysis' }))
    expect(await card.findByText('Spending is above plan')).toBeInTheDocument()
    expect(card.getByText('Watch')).toBeInTheDocument()
    expect(card.getByText('Debt is falling')).toBeInTheDocument()
    expect(card.getByText('Food is over budget')).toBeInTheDocument()
    expect(card.getByText('Cap Food at 300')).toBeInTheDocument()
    expect(card.queryByLabelText('Claude’s reply')).not.toBeInTheDocument()
  })

  it('keeps a reply it cannot read, and says what to do', async () => {
    const card = await renderCard()
    await userEvent.click(await card.findByRole('button', { name: 'Paste reply' }))
    await userEvent.type(card.getByLabelText('Claude’s reply'), 'Looks fine')
    await userEvent.click(card.getByRole('button', { name: 'Show analysis' }))
    expect(card.getByRole('alert')).toHaveTextContent('Copy Claude’s whole reply')
    expect(card.getByLabelText('Claude’s reply')).toHaveValue('Looks fine')
  })
})
