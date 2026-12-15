/// <reference types="vite/client" />

// Only these reach the browser. Both are PUBLIC by design. Never add a secret here.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** Web Push public (VAPID) key. Unset = the Reminders card stays hidden. */
  readonly VITE_VAPID_PUBLIC_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
