import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { AppUpdate } from './features/app-update/AppUpdate'
import { createSupabaseAuthService } from './features/auth/auth-service'
import { readRedirectError } from './features/auth/redirect-error'
import { supabase } from './lib/supabase'

const queryClient = new QueryClient({
  defaultOptions: {
    // Don't keep personal data in memory longer than needed.
    queries: { gcTime: 5 * 60_000, retry: 1 },
  },
})
const authService = createSupabaseAuthService(supabase)

// Read an OAuth failure once, then drop it from the address bar so a reload
// or a shared link doesn't show it again.
const redirectError = readRedirectError(window.location.href)
if (redirectError) window.history.replaceState(window.history.state, '', redirectError.cleanUrl)

const root = document.getElementById('root')
if (!root) throw new Error('#root not found')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App authService={authService} redirectError={redirectError?.message ?? null} />
      {/* Outside the auth gate: a new version is offered on the sign-in screen too. */}
      <AppUpdate />
    </QueryClientProvider>
  </StrictMode>,
)
