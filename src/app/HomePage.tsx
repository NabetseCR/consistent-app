import { useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AuthService } from '@/features/auth/auth-service'
import { EnrollTotpScreen } from '@/features/auth/components/EnrollTotpScreen'
import { supabase } from '@/lib/supabase'

/** Placeholder home: proves an aal2 session can read its own profile through RLS. */
export function HomePage({ authService }: { authService: AuthService }) {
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
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Home</h1>
      {profile.isPending && <p aria-busy="true">Loading profile…</p>}
      {profile.isError && <p role="alert">Could not load your profile.</p>}
      {profile.data && (
        <p>
          Home currency: {profile.data.home_currency} · Time zone: {profile.data.timezone}
        </p>
      )}
      <section aria-labelledby="security-heading" className="flex flex-col items-start gap-2">
        <h2 id="security-heading" className="text-lg font-semibold">
          Security
        </h2>
        <p>Keep a second authenticator (for example in your password manager) so losing your phone doesn't lock you out.</p>
        <Button variant="outline" onClick={() => setAddingBackup(true)}>
          Add backup authenticator
        </Button>
      </section>
    </div>
  )
}
