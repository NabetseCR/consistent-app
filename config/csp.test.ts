import { describe, expect, it } from 'vitest'
import { buildCsp } from './csp'

const directive = (csp: string, name: string) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `))

describe('buildCsp', () => {
  it('allows only the exact Supabase origin (https + wss) in connect-src', () => {
    const csp = buildCsp({ supabaseUrl: 'https://abcd1234.supabase.co' })
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' https://abcd1234.supabase.co wss://abcd1234.supabase.co",
    )
  })

  it('maps a local http URL to ws for realtime', () => {
    const csp = buildCsp({ supabaseUrl: 'http://127.0.0.1:54321' })
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' http://127.0.0.1:54321 ws://127.0.0.1:54321",
    )
  })

  it('uses only the origin, dropping any path', () => {
    const csp = buildCsp({ supabaseUrl: 'https://abcd1234.supabase.co/rest/v1/' })
    expect(directive(csp, 'connect-src')).toContain('https://abcd1234.supabase.co ')
    expect(csp).not.toContain('/rest/v1')
  })

  it('never allows inline or eval scripts', () => {
    const csp = buildCsp({ supabaseUrl: 'https://abcd1234.supabase.co' })
    expect(directive(csp, 'script-src')).toBe("script-src 'self'")
    expect(csp).not.toContain('unsafe-eval')
  })

  it('locks down framing, plugins, base and forms', () => {
    const csp = buildCsp({ supabaseUrl: 'https://abcd1234.supabase.co' })
    expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'")
    expect(directive(csp, 'object-src')).toBe("object-src 'none'")
    expect(directive(csp, 'base-uri')).toBe("base-uri 'self'")
    expect(directive(csp, 'form-action')).toBe("form-action 'self'")
    expect(directive(csp, 'default-src')).toBe("default-src 'self'")
  })

  it('omits directives that browsers ignore in a <meta> tag', () => {
    const csp = buildCsp({ supabaseUrl: 'https://abcd1234.supabase.co', forMeta: true })
    expect(csp).not.toContain('frame-ancestors')
    expect(directive(csp, 'connect-src')).toContain('https://abcd1234.supabase.co')
  })

  // eslint-disable-next-line no-script-url -- hostile input under test, never executed
  it.each(['', 'not a url', 'ftp://abcd.supabase.co', 'javascript:alert(1)'])(
    'rejects an invalid Supabase URL: %j',
    (supabaseUrl) => {
      expect(() => buildCsp({ supabaseUrl })).toThrow(/Supabase URL/)
    },
  )
})
