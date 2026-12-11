import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { AuthGate } from './features/auth/AuthGate'
import type { AuthService } from './features/auth/auth-service'
import { EnrollTotpScreen } from './features/auth/components/EnrollTotpScreen'
import { signOutEverywhere } from './features/auth/sign-out'
import { supabase } from './lib/supabase'

type Props = { authService: AuthService }

export function App({ authService, redirectError = null }: Props & { redirectError?: string | null }) {
  return (
    <AuthGate authService={authService} redirectError={redirectError}>
      <AppShell authService={authService} />
    </AuthGate>
  )
}

/** Step 1 shell: proves an aal2 session can read its own profile through RLS. */
function AppShell({ authService }: Props) {
  const queryClient = useQueryClient()
  const [addingBackup, setAddingBackup] = useState(false)
  const startBackupEnrollment = useCallback(() => authService.startTotpEnrollment('Backup'), [authService])
  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('home_currency, timezone').single()
      if (error) throw error
      return data as { home_currency: string; timezone: string }
    },
  })

  if (addingBackup) {
    return (
      <EnrollTotpScreen
        title="Add a backup authenticator"
        startEnrollment={startBackupEnrollment}
        onVerify={async (factorId, code) => {
          await authService.verifyTotp(factorId, code)
          setAddingBackup(false)
        }}
      />
    )
  }

  return (
    <main>
      <h1>ConsistentApp</h1>
      {profile.isPending && <p aria-busy="true">Loading profile…</p>}
      {profile.isError && <p role="alert">Could not load your profile.</p>}
      {profile.data && (
        <p>
          Home currency: {profile.data.home_currency} · Time zone: {profile.data.timezone}
        </p>
      )}
      <section aria-labelledby="security-heading">
        <h2 id="security-heading">Security</h2>
        <p>Keep a second authenticator (for example in your password manager) so losing your phone doesn't lock you out.</p>
        <button type="button" onClick={() => setAddingBackup(true)}>
          Add backup authenticator
        </button>
      </section>
      <button type="button" onClick={() => void signOutEverywhere(authService, queryClient)}>
        Sign out everywhere
      </button>
    </main>
  )
}
