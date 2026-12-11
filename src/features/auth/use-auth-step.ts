import { useCallback, useEffect, useState } from 'react'
import type { AuthService } from './auth-service'
import { resolveAuthStep, type Assurance, type AuthStep } from './auth-step'

type State = { status: 'loading' } | { status: 'error' } | { status: 'resolved'; step: AuthStep }

const resolved = (assurance: Assurance): State => ({ status: 'resolved', step: resolveAuthStep(assurance) })
// Fail closed: an error never unlocks the app.
const failed: State = { status: 'error' }

/** Keeps the current auth step in sync with Supabase auth events. */
export function useAuthStep(authService: AuthService) {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    let active = true
    const load = () => {
      authService.getAssurance().then(
        (assurance) => active && setState(resolved(assurance)),
        () => active && setState(failed),
      )
    }
    load()
    const unsubscribe = authService.onChange(load)
    return () => {
      active = false
      unsubscribe()
    }
  }, [authService])

  /** For event handlers (after a TOTP verify, or "try again"). */
  const refresh = useCallback(async () => {
    try {
      setState(resolved(await authService.getAssurance()))
    } catch {
      setState(failed)
    }
  }, [authService])

  return { state, refresh }
}
