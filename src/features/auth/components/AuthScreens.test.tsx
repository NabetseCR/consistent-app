import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChallengeTotpScreen } from './ChallengeTotpScreen'
import { EnrollTotpScreen } from './EnrollTotpScreen'
import { SignInScreen } from './SignInScreen'

// The owner asked for a black sign-in with white text. `dark` switches the
// shared tokens, so buttons and inputs invert with it.
describe('auth screens', () => {
  it('shows the sign-in on the dark brand shell with a tagline', () => {
    render(<SignInScreen onSignIn={vi.fn(async () => {})} />)

    expect(screen.getByRole('main')).toHaveClass('dark')
    expect(screen.getByRole('heading', { level: 1, name: 'ConsistentApp' })).toBeInTheDocument()
    expect(screen.getByText('Finances, health and gospel study, one day at a time.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
  })

  it('shows the code challenge on the same shell', () => {
    render(<ChallengeTotpScreen onVerify={vi.fn(async () => {})} />)

    expect(screen.getByRole('main')).toHaveClass('dark')
    expect(screen.getByRole('heading', { level: 1, name: 'Enter your authenticator code' })).toBeInTheDocument()
  })

  it('shows authenticator setup on the same shell', async () => {
    render(
      <EnrollTotpScreen
        startEnrollment={vi.fn(async () => ({ factorId: 'f', qrCodeDataUrl: 'data:image/svg+xml;utf-8,<svg/>', secret: 'ABC' }))}
        onVerify={vi.fn(async () => {})}
      />,
    )

    expect(await screen.findByRole('heading', { level: 1, name: 'Set up your authenticator' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveClass('dark')
  })
})
