// These are UX tests for the gate's state machine. They are NOT the security
// boundary: the database (restrictive aal2 RLS policies) is. See supabase/tests
// and tests/integration for the tests that try to break access.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AuthGate } from './AuthGate'
import type { Assurance, AuthService } from './auth-service'

function fakeAuthService(initial: Assurance, overrides: Partial<AuthService> = {}) {
  let assurance = initial
  const listeners = new Set<() => void>()
  const service: AuthService = {
    getAssurance: vi.fn(async () => assurance),
    onChange: vi.fn((cb: () => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }),
    signInWithGoogle: vi.fn(async () => {}),
    startTotpEnrollment: vi.fn(async () => ({
      factorId: 'factor-new',
      qrCodeDataUrl: 'data:image/svg+xml;utf-8,<svg/>',
      secret: 'JBSWY3DPEHPK3PXP',
    })),
    getVerifiedTotpFactorIds: vi.fn(async () => ['factor-verified']),
    verifyTotp: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    ...overrides,
  }
  const setAssurance = (next: Assurance) => {
    assurance = next
    listeners.forEach((l) => l())
  }
  return { service, setAssurance }
}

const SIGNED_OUT: Assurance = { hasSession: false, currentLevel: null, nextLevel: null }
const NEEDS_ENROLL: Assurance = { hasSession: true, currentLevel: 'aal1', nextLevel: 'aal1' }
const NEEDS_CHALLENGE: Assurance = { hasSession: true, currentLevel: 'aal1', nextLevel: 'aal2' }
const READY: Assurance = { hasSession: true, currentLevel: 'aal2', nextLevel: 'aal2' }

const renderGate = (service: AuthService) =>
  render(
    <AuthGate authService={service}>
      <p>secret app content</p>
    </AuthGate>,
  )

describe('AuthGate', () => {
  it('shows only the Google sign-in when signed out', async () => {
    const { service } = fakeAuthService(SIGNED_OUT)
    renderGate(service)

    await userEvent.click(await screen.findByRole('button', { name: /sign in with google/i }))

    expect(service.signInWithGoogle).toHaveBeenCalledOnce()
    expect(screen.queryByText('secret app content')).not.toBeInTheDocument()
  })

  it('explains a rejected sign-in from the redirect on the sign-in screen', async () => {
    const { service } = fakeAuthService(SIGNED_OUT)
    render(
      <AuthGate authService={service} redirectError="This Google account isn't allowed.">
        <p>secret app content</p>
      </AuthGate>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent("This Google account isn't allowed.")
    expect(screen.getByRole('button', { name: /sign in with google/i })).toBeInTheDocument()
  })

  it('clears the redirect error once the user tries again', async () => {
    const { service } = fakeAuthService(SIGNED_OUT)
    render(
      <AuthGate authService={service} redirectError="Sign-in was cancelled.">
        <p>secret app content</p>
      </AuthGate>,
    )

    await userEvent.click(await screen.findByRole('button', { name: /sign in with google/i }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('forces TOTP enrollment and only opens the app after the session reaches aal2', async () => {
    const { service, setAssurance } = fakeAuthService(NEEDS_ENROLL)
    renderGate(service)

    expect(await screen.findByRole('img', { name: /authenticator qr code/i })).toBeInTheDocument()
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText(/6-digit code/i), '123456')
    await userEvent.click(screen.getByRole('button', { name: /verify/i }))

    expect(service.verifyTotp).toHaveBeenCalledWith('factor-new', '123456')
    expect(screen.queryByText('secret app content')).not.toBeInTheDocument()

    setAssurance(READY)
    expect(await screen.findByText('secret app content')).toBeInTheDocument()
  })

  it('challenges with the verified factor when one already exists', async () => {
    const { service } = fakeAuthService(NEEDS_CHALLENGE)
    renderGate(service)

    await userEvent.type(await screen.findByLabelText(/6-digit code/i), '654321')
    await userEvent.click(screen.getByRole('button', { name: /verify/i }))

    expect(service.verifyTotp).toHaveBeenCalledWith('factor-verified', '654321')
    expect(service.startTotpEnrollment).not.toHaveBeenCalled()
  })

  it('accepts a code from the backup authenticator on the first try', async () => {
    // Prod bug: with two verified factors the gate only tried the first one,
    // so a code from the other authenticator was rejected once, then accepted.
    let ready = false
    const { service } = fakeAuthService(NEEDS_CHALLENGE, {
      getVerifiedTotpFactorIds: vi.fn(async () => ['factor-main', 'factor-backup']),
      getAssurance: vi.fn(async () => (ready ? READY : NEEDS_CHALLENGE)),
      verifyTotp: vi.fn(async (factorId: string) => {
        if (factorId !== 'factor-backup') throw new Error('Invalid TOTP code entered')
        ready = true
      }),
    })
    renderGate(service)

    await userEvent.type(await screen.findByLabelText(/6-digit code/i), '246810')
    await userEvent.click(screen.getByRole('button', { name: /verify/i }))

    expect(await screen.findByText('secret app content')).toBeInTheDocument()
    expect(service.verifyTotp).toHaveBeenNthCalledWith(1, 'factor-main', '246810')
    expect(service.verifyTotp).toHaveBeenNthCalledWith(2, 'factor-backup', '246810')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('stops at the first authenticator that accepts the code', async () => {
    const { service } = fakeAuthService(NEEDS_CHALLENGE, {
      getVerifiedTotpFactorIds: vi.fn(async () => ['factor-main', 'factor-backup']),
    })
    renderGate(service)

    await userEvent.type(await screen.findByLabelText(/6-digit code/i), '135791')
    await userEvent.click(screen.getByRole('button', { name: /verify/i }))

    await waitFor(() => expect(service.verifyTotp).toHaveBeenCalledWith('factor-main', '135791'))
    expect(service.verifyTotp).toHaveBeenCalledTimes(1)
  })

  it('rejects the code when no authenticator accepts it', async () => {
    const { service } = fakeAuthService(NEEDS_CHALLENGE, {
      getVerifiedTotpFactorIds: vi.fn(async () => ['factor-main', 'factor-backup']),
      verifyTotp: vi.fn(async () => {
        throw new Error('Invalid TOTP code entered')
      }),
    })
    renderGate(service)

    await userEvent.type(await screen.findByLabelText(/6-digit code/i), '000000')
    await userEvent.click(screen.getByRole('button', { name: /verify/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/code was not accepted/i)
    expect(service.verifyTotp).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('secret app content')).not.toBeInTheDocument()
  })

  it('keeps verify disabled until exactly 6 digits are entered', async () => {
    const { service } = fakeAuthService(NEEDS_CHALLENGE)
    renderGate(service)

    const input = await screen.findByLabelText(/6-digit code/i)
    const verify = screen.getByRole('button', { name: /verify/i })
    await userEvent.type(input, '12a34')
    expect(verify).toBeDisabled()
    await userEvent.type(input, '56')
    expect(input).toHaveValue('123456')
    expect(verify).toBeEnabled()
  })

  it('shows an error and stays locked when the code is rejected', async () => {
    const { service } = fakeAuthService(NEEDS_CHALLENGE, {
      verifyTotp: vi.fn(async () => {
        throw new Error('Invalid TOTP code entered')
      }),
    })
    renderGate(service)

    await userEvent.type(await screen.findByLabelText(/6-digit code/i), '000000')
    await userEvent.click(screen.getByRole('button', { name: /verify/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/code was not accepted/i)
    expect(screen.queryByText('secret app content')).not.toBeInTheDocument()
  })

  it('renders the app for an aal2 session', async () => {
    const { service } = fakeAuthService(READY)
    renderGate(service)
    expect(await screen.findByText('secret app content')).toBeInTheDocument()
  })

  it('locks the app again when the session drops (e.g. signed out in another tab)', async () => {
    const { service, setAssurance } = fakeAuthService(READY)
    renderGate(service)
    await screen.findByText('secret app content')

    setAssurance(SIGNED_OUT)

    await waitFor(() => expect(screen.queryByText('secret app content')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: /sign in with google/i })).toBeInTheDocument()
  })

  it('unsubscribes from auth changes on unmount', async () => {
    const { service } = fakeAuthService(READY)
    const { unmount } = renderGate(service)
    await screen.findByText('secret app content')
    const unsubscribe = vi.mocked(service.onChange).mock.results[0]?.value as () => boolean
    expect(unsubscribe).toBeTypeOf('function')
    unmount()
    expect(unsubscribe()).toBe(false) // listener already removed
  })
})
