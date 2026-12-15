import { useCallback, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { AuthService } from '@/features/auth/auth-service'
import { EnrollTotpScreen } from '@/features/auth/components/EnrollTotpScreen'

/** Home: the dashboard cards (wired in routes), then account security. */
export function HomePage({ authService, children }: { authService: AuthService; children?: ReactNode }) {
  const [addingBackup, setAddingBackup] = useState(false)
  const startBackupEnrollment = useCallback(() => authService.startTotpEnrollment('Backup'), [authService])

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
      {children}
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
