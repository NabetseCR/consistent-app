// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type HeaderRule = { source: string; headers: { key: string; value: string }[] }
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
  headers: HeaderRule[]
}

const headersFor = (source: string) => {
  const rule = vercel.headers.find((h) => h.source === source)
  if (!rule) throw new Error(`no header rule for ${source}`)
  return Object.fromEntries(rule.headers.map((h) => [h.key.toLowerCase(), h.value]))
}

describe('vercel.json security headers (all routes)', () => {
  const h = headersFor('/(.*)')

  it('sends a CSP with strict scripts and no framing', () => {
    const csp = h['content-security-policy'] ?? ''
    expect(csp).toMatch(/script-src 'self'(;|$)/)
    expect(csp).not.toContain('unsafe-eval')
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
    // The header can't know the project ref; the build-time <meta> CSP narrows it.
    expect(csp).toContain('https://*.supabase.co')
  })

  it.each([
    ['strict-transport-security', 'max-age=63072000; includeSubDomains'],
    ['x-frame-options', 'DENY'],
    ['x-content-type-options', 'nosniff'],
    ['referrer-policy', 'no-referrer'],
    ['cross-origin-opener-policy', 'same-origin'],
  ])('sets %s', (key, value) => {
    expect(h[key]).toBe(value)
  })

  it('disables powerful browser features the app never uses', () => {
    expect(h['permissions-policy']).toContain('camera=()')
    expect(h['permissions-policy']).toContain('microphone=()')
    expect(h['permissions-policy']).toContain('geolocation=()')
  })
})

describe('vercel.json service worker caching', () => {
  it('never lets the CDN or browser cache a stale service worker', () => {
    expect(headersFor('/sw.js')['cache-control']).toBe('no-cache')
  })
})
