import { AuthHeading, AuthShell } from './AuthShell'
import { TotpCodeForm } from './TotpCodeForm'

type Props = { onVerify: (code: string) => Promise<void> }

export function ChallengeTotpScreen({ onVerify }: Props) {
  return (
    <AuthShell>
      <AuthHeading title="Enter your authenticator code">Open your authenticator app and enter the 6 digits.</AuthHeading>
      <TotpCodeForm onSubmit={onVerify} />
    </AuthShell>
  )
}
