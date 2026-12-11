export type Aal = 'aal1' | 'aal2'

export type Assurance = {
  hasSession: boolean
  currentLevel: Aal | null
  /** aal2 when the user has a verified factor, i.e. could reach aal2. */
  nextLevel: Aal | null
}

export type AuthStep = 'signed-out' | 'enroll' | 'challenge' | 'ready'

/**
 * Pure decision of which screen to show. Fails closed: anything that is not
 * an explicit aal2 session never reaches 'ready'.
 *
 * This is UX, not security. The database denies non-aal2 sessions on its own.
 */
export function resolveAuthStep({ hasSession, currentLevel, nextLevel }: Assurance): AuthStep {
  if (!hasSession) return 'signed-out'
  if (currentLevel === 'aal2') return 'ready'
  if (nextLevel === 'aal2') return 'challenge'
  return 'enroll'
}
