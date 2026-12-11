import { useState } from 'react'

type Props = { onSignIn: () => Promise<void> }

export function SignInScreen({ onSignIn }: Props) {
  const [error, setError] = useState(false)
  return (
    <main>
      <h1>ConsistentApp</h1>
      <button
        type="button"
        onClick={() => {
          setError(false)
          onSignIn().catch(() => setError(true))
        }}
      >
        Sign in with Google
      </button>
      {error && <p role="alert">Sign-in could not start. Please try again.</p>}
    </main>
  )
}
