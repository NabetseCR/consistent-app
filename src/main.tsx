import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { createSupabaseAuthService } from './features/auth/auth-service'
import { supabase } from './lib/supabase'

const queryClient = new QueryClient({
  defaultOptions: {
    // Don't keep personal data in memory longer than needed.
    queries: { gcTime: 5 * 60_000, retry: 1 },
  },
})
const authService = createSupabaseAuthService(supabase)

const root = document.getElementById('root')
if (!root) throw new Error('#root not found')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App authService={authService} />
    </QueryClientProvider>
  </StrictMode>,
)
