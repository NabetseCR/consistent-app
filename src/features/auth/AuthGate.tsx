import { useCallback, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { AuthService } from './auth-service'
import { AuthShell } from './components/AuthShell'
import { ChallengeTotpScreen } from './components/ChallengeTotpScreen'
import { EnrollTotpScreen } from './components/EnrollTotpScreen'
import { SignInScreen } from './components/SignInScreen'
import { useAuthStep } from './use-auth-step'

type Props = {
  authService: AuthService
  children: ReactNode
  /** Fixed message from readRedirectError(), read once at startup. */
  redirectError?: string | null
}

/**
 * Container: decides which auth screen to show. Presentational screens live in
 * ./components and receive only callbacks.
 *
 * This is the UX gate. The security gate is the database: every table has a
 * RESTRICTIVE policy requiring an aal2 JWT, so bypassing this component in
 * DevTools gets an attacker zero rows.
 */
/**
 * The owner may have more than one verified authenticator (main + backup), and
 * the code alone can't say which one produced it. Try each until one accepts;
 * the server's MFA rate limits still apply to every attempt.
 */
async function verifyWithAnyFactor(authService: AuthService, code: string) {
  const factorIds = await authService.getVerifiedTotpFactorIds()
  let lastError: unknown = new Error('No verified authenticator found')
  for (const factorId of factorIds) {
    try {
      await authService.verifyTotp(factorId, code)
      return
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export function AuthGate({ authService, children, redirectError = null }: Props) {
  const { state, refresh } = useAuthStep(authService)
  // Stable identity: EnrollTotpScreen starts a new enrollment whenever this changes.
  const startEnrollment = useCallback(() => authService.startTotpEnrollment(), [authService])

  if (state.status === 'loading') {
    return (
      <AuthShell>
        <p aria-busy="true" className="text-white/70">
          Loading…
        </p>
      </AuthShell>
    )
  }
  if (state.status === 'error') {
    return (
      <AuthShell>
        <div role="alert" className="flex flex-col gap-3">
          <p>Could not check your session.</p>
          <Button variant="outline" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      </AuthShell>
    )
  }

  switch (state.step) {
    case 'signed-out':
      return (
        <SignInScreen
          onSignIn={() => authService.signInWithGoogle()}
          initialError={redirectError}
        />
      )
    case 'enroll':
      return (
        <EnrollTotpScreen
          startEnrollment={startEnrollment}
          onVerify={async (factorId, code) => {
            await authService.verifyTotp(factorId, code)
            await refresh()
          }}
        />
      )
    case 'challenge':
      return (
        <ChallengeTotpScreen
          onVerify={async (code) => {
            await verifyWithAnyFactor(authService, code)
            await refresh()
          }}
        />
      )
    case 'ready':
      return <>{children}</>
  }
}
