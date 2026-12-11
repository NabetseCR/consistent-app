/**
 * Supabase sends OAuth failures back to the Site URL as `error`,
 * `error_code` and `error_description` params (query or hash). supabase-js
 * swallows them, so without this the user just sees the sign-in screen again.
 *
 * We map them to a FIXED set of messages and never echo the raw description:
 * it is attacker-controllable via a crafted link.
 */
const ERROR_PARAMS = ['error', 'error_code', 'error_description'] as const

export const REDIRECT_MESSAGES = {
  notAllowed: "This Google account isn't allowed to use ConsistentApp.",
  cancelled: 'Sign-in was cancelled.',
  failed: 'Sign-in failed. Please try again.',
} as const

export type RedirectError = { message: string; cleanUrl: string }

function stripErrorParams(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const key of ERROR_PARAMS) next.delete(key)
  return next
}

function hasError(params: URLSearchParams): boolean {
  return ERROR_PARAMS.some((key) => params.has(key))
}

function toMessage(params: URLSearchParams): string {
  const description = params.get('error_description') ?? ''
  // Raised by the auth.users trigger (private.enforce_signup_allowlist) and
  // surfaced by GoTrue as a generic database error.
  if (/database error saving new user/i.test(description)) return REDIRECT_MESSAGES.notAllowed
  if (params.get('error') === 'access_denied') return REDIRECT_MESSAGES.cancelled
  return REDIRECT_MESSAGES.failed
}

export function readRedirectError(href: string): RedirectError | null {
  const url = new URL(href)
  // Copy: url.searchParams is live and is cleared when url.search changes below.
  const query = new URLSearchParams(url.search)
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''))

  const source = hasError(query) ? query : hasError(hash) ? hash : null
  if (!source) return null
  const message = toMessage(source)

  const cleanQuery = stripErrorParams(query).toString()
  url.search = cleanQuery ? `?${cleanQuery}` : ''

  if (hasError(hash)) {
    const cleanHash = stripErrorParams(hash).toString()
    url.hash = cleanHash ? `#${cleanHash}` : ''
  }

  return { message, cleanUrl: url.toString() }
}
