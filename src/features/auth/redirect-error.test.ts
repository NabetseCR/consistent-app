import { describe, expect, it } from 'vitest'
import { readRedirectError } from './redirect-error'

const BASE = 'https://consistent-app.vercel.app/'

describe('readRedirectError', () => {
  it('returns null for a normal URL and leaves it alone', () => {
    expect(readRedirectError(`${BASE}?tab=1#top`)).toBeNull()
  })

  it('maps the sign-up gate rejection to a "not allowed" message', () => {
    const url = `${BASE}?error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user`
    expect(readRedirectError(url)?.message).toMatch(/isn't allowed/i)
  })

  it('maps a cancelled Google consent to a "cancelled" message', () => {
    const url = `${BASE}?error=access_denied&error_description=The+user+denied+access`
    expect(readRedirectError(url)?.message).toMatch(/cancelled/i)
  })

  it('reads errors from the hash fragment too', () => {
    const url = `${BASE}#error=server_error&error_description=Database+error+saving+new+user`
    expect(readRedirectError(url)?.message).toMatch(/isn't allowed/i)
  })

  it('never echoes the raw provider description back to the page', () => {
    const url = `${BASE}?error=server_error&error_description=%3Cimg+src%3Dx%3E+call+555-0100`
    const result = readRedirectError(url)
    expect(result?.message).toMatch(/sign-in failed/i)
    expect(result?.message).not.toContain('<img')
    expect(result?.message).not.toContain('555-0100')
  })

  it('returns a clean URL with only the error params removed', () => {
    const url = `${BASE}?keep=1&error=server_error&error_code=x&error_description=y#section`
    expect(readRedirectError(url)?.cleanUrl).toBe(`${BASE}?keep=1#section`)
  })

  it('removes error params from the hash and drops an empty hash', () => {
    const url = `${BASE}#error=access_denied&error_description=denied`
    expect(readRedirectError(url)?.cleanUrl).toBe(BASE)
  })
})
