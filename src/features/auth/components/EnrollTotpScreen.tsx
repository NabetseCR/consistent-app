import { useEffect, useState } from 'react'
import type { TotpEnrollment } from '../auth-service'
import { TotpCodeForm } from './TotpCodeForm'

type Props = {
  startEnrollment: () => Promise<TotpEnrollment>
  onVerify: (factorId: string, code: string) => Promise<void>
  title?: string
}

export function EnrollTotpScreen({ startEnrollment, onVerify, title = 'Set up your authenticator' }: Props) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    startEnrollment()
      .then((e) => active && setEnrollment(e))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [startEnrollment])

  if (failed) return <p role="alert">Could not start authenticator setup. Reload to try again.</p>
  if (!enrollment) return <p aria-busy="true">Preparing authenticator setup…</p>

  return (
    <main>
      <h1>{title}</h1>
      <p>Two-factor authentication is required. Scan this code with your authenticator app.</p>
      <img src={enrollment.qrCodeDataUrl} alt="Authenticator QR code" width={200} height={200} />
      <p>
        Or enter this key manually: <code>{enrollment.secret}</code>
      </p>
      <TotpCodeForm onSubmit={(code) => onVerify(enrollment.factorId, code)} />
    </main>
  )
}
