import { useId, useState, type FormEvent } from 'react'

type Props = { onSubmit: (code: string) => Promise<void> }

const CODE_LENGTH = 6

/** 6-digit TOTP input. Shared by enrollment and challenge screens. */
export function TotpCodeForm({ onSubmit }: Props) {
  const inputId = useId()
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [rejected, setRejected] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setRejected(false)
    try {
      await onSubmit(code)
    } catch {
      // Don't echo the server error: it adds nothing for the user.
      setRejected(true)
      setCode('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)}>
      <label htmlFor={inputId}>6-digit code</label>
      <input
        id={inputId}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
      />
      <button type="submit" disabled={code.length !== CODE_LENGTH || submitting}>
        Verify
      </button>
      {rejected && <p role="alert">That code was not accepted. Wait for a new code and try again.</p>}
    </form>
  )
}
