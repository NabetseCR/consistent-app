import { useState } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { appRoutes } from './app/routes'
import { AuthGate } from './features/auth/AuthGate'
import type { AuthService } from './features/auth/auth-service'

type Props = { authService: AuthService; redirectError?: string | null }

export function App({ authService, redirectError = null }: Props) {
  return (
    <AuthGate authService={authService} redirectError={redirectError}>
      <AppRouter authService={authService} />
    </AuthGate>
  )
}

/** Created only after AuthGate lets us through, so no route renders without aal2. */
function AppRouter({ authService }: { authService: AuthService }) {
  const [router] = useState(() => createBrowserRouter(appRoutes(authService)))
  return <RouterProvider router={router} />
}
