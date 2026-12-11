import { useState } from 'react'

type Props = {
  onSignIn: () => Promise<void>
  /** Why the last redirect came back without a session (fixed text only). */
  initialError?: string | null
}

export function SignInScreen({ onSignIn, initialError = null }: Props) {
  const [error, setError] = useState<string | null>(initialError)
  return (
    <main>
      <h1>ConsistentApp</h1>
      <button
        type="button"
        onClick={() => {
          setError(null)
          onSignIn().catch(() => setError('Sign-in could not start. Please try again.'))
        }}
      >
        Sign in with Google
      </button>
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
