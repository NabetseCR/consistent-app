/// <reference types="vite/client" />

// Only these reach the browser. Both are PUBLIC by design. Never add a secret here.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
