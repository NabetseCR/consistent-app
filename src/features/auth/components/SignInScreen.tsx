import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { AuthShell } from './AuthShell'

type Props = {
  onSignIn: () => Promise<void>
  /** Why the last redirect came back without a session (fixed text only). */
  initialError?: string | null
}

export function SignInScreen({ onSignIn, initialError = null }: Props) {
  const [error, setError] = useState<string | null>(initialError)
  return (
    <AuthShell>
      <header className="flex flex-col gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">ConsistentApp</h1>
        <p className="text-lg text-white/70">Finances, health and gospel study, one day at a time.</p>
      </header>
      <Button
        size="lg"
        className="w-full"
        onClick={() => {
          setError(null)
          onSignIn().catch(() => setError('Sign-in could not start. Please try again.'))
        }}
      >
        Continue with Google
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </AuthShell>
  )
}
