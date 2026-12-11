import type { QueryClient } from '@tanstack/react-query'
import type { AuthService } from './auth-service'

/**
 * Revokes the session everywhere and drops all cached server data, even if the
 * network call fails: personal data must not outlive the session in memory.
 */
export async function signOutEverywhere(
  authService: Pick<AuthService, 'signOut'>,
  queryClient: QueryClient,
): Promise<void> {
  try {
    await authService.signOut()
  } finally {
    queryClient.clear()
  }
}
