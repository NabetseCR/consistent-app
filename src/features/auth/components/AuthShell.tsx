import type { ReactNode } from 'react'

/**
 * Black, centered frame for every screen before the app opens (sign-in, code,
 * setup, loading). `dark` switches the shared tokens, so Button and Input
 * invert to white-on-black without their own styles.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="dark flex min-h-dvh flex-col items-center justify-center bg-black px-6 py-[max(3rem,env(safe-area-inset-top))] text-white">
      <div className="flex w-full max-w-sm flex-col gap-6">{children}</div>
    </main>
  )
}

/** Shared heading block: a title and an optional muted line under it. */
export function AuthHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children && <p className="text-sm text-white/70">{children}</p>}
    </header>
  )
}
