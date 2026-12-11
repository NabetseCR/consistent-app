/**
 * Builds the Content-Security-Policy for the app.
 *
 * Two copies are enforced and the browser applies their INTERSECTION:
 *  - vercel.json header: static, so connect-src can only say https://*.supabase.co,
 *    but it is the only place frame-ancestors works.
 *  - <meta> tag injected at build time (see vite.config.ts): knows the exact
 *    project URL from VITE_SUPABASE_URL, narrowing connect-src to that one origin.
 *
 * style-src allows 'unsafe-inline' as a known concession (Radix/shadcn and Recharts
 * set inline style attributes). script-src stays strict, which is what blocks XSS
 * from reading the session token in localStorage.
 */
export type CspOptions = {
  supabaseUrl: string
  /** Leave out directives that browsers ignore inside a <meta> CSP. */
  forMeta?: boolean
}

function supabaseOrigins(supabaseUrl: string): { http: string; ws: string } {
  let url: URL
  try {
    url = new URL(supabaseUrl)
  } catch {
    throw new Error(`Invalid Supabase URL for CSP: ${JSON.stringify(supabaseUrl)}`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Invalid Supabase URL for CSP (must be http/https): ${url.protocol}`)
  }
  const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return { http: url.origin, ws: `${wsProtocol}//${url.host}` }
}

export function buildCsp({ supabaseUrl, forMeta = false }: CspOptions): string {
  const supabase = supabaseOrigins(supabaseUrl)
  const directives: [string, string][] = [
    ['default-src', "'self'"],
    ['script-src', "'self'"],
    ['connect-src', `'self' ${supabase.http} ${supabase.ws}`],
    ['img-src', "'self' data:"],
    ['style-src', "'self' 'unsafe-inline'"],
    ['font-src', "'self'"],
    ['worker-src', "'self'"],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['form-action', "'self'"],
  ]
  if (!forMeta) {
    directives.push(['frame-ancestors', "'none'"], ['upgrade-insecure-requests', ''])
  }
  return directives.map(([name, value]) => `${name} ${value}`.trim()).join('; ')
}
