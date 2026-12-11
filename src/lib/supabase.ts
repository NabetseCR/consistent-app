import { createClient } from '@supabase/supabase-js'

function requireEnv(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing ${name}. Copy the values from \`supabase status\` into .env.local.`)
  }
  return value
}

/**
 * The only Supabase client in the app. It carries the PUBLIC publishable key:
 * every row is protected by RLS, not by hiding this key.
 */
export const supabase = createClient(
  requireEnv('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  requireEnv('VITE_SUPABASE_PUBLISHABLE_KEY', import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY),
  {
    auth: {
      // PKCE: the OAuth redirect carries a one-time code, never tokens in the URL.
      flowType: 'pkce',
      persistSession: true, // localStorage (decision D3), protected by the strict CSP
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
)
