import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { AuthService } from '@/features/auth/auth-service'
import { appRoutes, financeScreens } from './routes'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

function renderAt(path: string) {
  const router = createMemoryRouter(appRoutes({} as AuthService), { initialEntries: [path] })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

describe('app routes', () => {
  it.each(financeScreens)('renders the $path placeholder', async ({ path, label }) => {
    renderAt(`/finances/${path}`)
    expect(await screen.findByRole('heading', { level: 2, name: label })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Finances' })).toHaveAttribute('aria-current', 'page')
  })

  it('redirects /finances to transactions', async () => {
    const router = renderAt('/finances')
    expect(await screen.findByRole('heading', { level: 2, name: 'Transactions' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/finances/transactions')
  })

  it('navigates between finance screens', async () => {
    const router = renderAt('/finances/setup')
    await userEvent.click(await screen.findByRole('link', { name: 'Budget' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Budget' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/finances/budget')
  })

  it('opens Gospel on the study screen from the main nav', async () => {
    const router = renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Gospel' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Study' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/gospel/study')
    expect(screen.getByRole('navigation', { name: 'Gospel' })).toBeInTheDocument()
  })

  it('navigates between Gospel screens', async () => {
    const router = renderAt('/gospel/study')
    await userEvent.click(await screen.findByRole('link', { name: 'Plans' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Reading plans' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/gospel/plans')
  })

  it('opens the Gospel journal', async () => {
    const router = renderAt('/gospel/plans')
    await userEvent.click(await screen.findByRole('link', { name: 'Journal' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Journal' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/gospel/journal')
  })

  it('opens Health on the habits screen from the main nav', async () => {
    const router = renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Health' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Habits' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/health/habits')
    expect(screen.getByRole('navigation', { name: 'Health' })).toBeInTheDocument()
  })

  it('opens the exercise screen from the Health tabs', async () => {
    const router = renderAt('/health/habits')
    await userEvent.click(await screen.findByRole('link', { name: 'Exercise' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Exercise' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/health/exercise')
  })

  it('opens the care screen from the Health tabs', async () => {
    const router = renderAt('/health/habits')
    await userEvent.click(await screen.findByRole('link', { name: 'Care' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Care' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/health/care')
  })

  it('opens Trips from the main navigation', async () => {
    const router = renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Trips' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Trips' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/trips')
  })

  it('opens the dental screen from the Health tabs', async () => {
    const router = renderAt('/health/care')
    await userEvent.click(await screen.findByRole('link', { name: 'Dental' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Dental' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/health/dental')
  })

  it('shows not found for unknown paths', async () => {
    renderAt('/nope')
    expect(await screen.findByRole('alert')).toHaveTextContent('Page not found.')
  })
})
