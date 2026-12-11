import { TotpCodeForm } from './TotpCodeForm'

type Props = { onVerify: (code: string) => Promise<void> }

export function ChallengeTotpScreen({ onVerify }: Props) {
  return (
    <main>
      <h1>Enter your authenticator code</h1>
      <TotpCodeForm onSubmit={onVerify} />
    </main>
  )
}
