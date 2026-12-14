import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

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
    <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
      <label htmlFor={inputId} className="text-sm font-medium">
        6-digit code
      </label>
      <Input
        id={inputId}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        className="h-12 text-center font-mono text-2xl tracking-[0.5em]"
      />
      <Button type="submit" size="lg" className="w-full" disabled={code.length !== CODE_LENGTH || submitting}>
        Verify
      </Button>
      {rejected && (
        <p role="alert" className="text-sm text-destructive">
          That code was not accepted. Wait for a new code and try again.
        </p>
      )}
    </form>
  )
}
