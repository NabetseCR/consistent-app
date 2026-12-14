import { useEffect, useState } from 'react'
import type { TotpEnrollment } from '../auth-service'
import { AuthHeading, AuthShell } from './AuthShell'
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

  if (failed) {
    return (
      <AuthShell>
        <p role="alert">Could not start authenticator setup. Reload to try again.</p>
      </AuthShell>
    )
  }
  if (!enrollment) {
    return (
      <AuthShell>
        <p aria-busy="true" className="text-white/70">
          Preparing authenticator setup…
        </p>
      </AuthShell>
    )
  }

  return (
    <AuthShell>
      <AuthHeading title={title}>
        Two-factor authentication is required. Scan this code with your authenticator app.
      </AuthHeading>
      {/* White plate: QR scanners need dark modules on a light background. */}
      <img
        src={enrollment.qrCodeDataUrl}
        alt="Authenticator QR code"
        width={200}
        height={200}
        className="self-center rounded-lg bg-white p-3"
      />
      <p className="text-sm text-white/70">
        Or enter this key manually: <code className="break-all text-white">{enrollment.secret}</code>
      </p>
      <TotpCodeForm onSubmit={(code) => onVerify(enrollment.factorId, code)} />
    </AuthShell>
  )
}
