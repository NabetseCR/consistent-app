import { describe, expect, it } from 'vitest'
import { findSecretsInText } from './check-bundle-secrets.ts'

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const fakeJwt = (payload: object) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.c2ln`

describe('findSecretsInText', () => {
  it('passes a bundle that only holds public values', () => {
    const text = `const url="https://abcd.supabase.co",key="sb_publishable_abc123XYZ";`
    expect(findSecretsInText(text)).toEqual([])
  })

  it('allows a legacy anon JWT (public by design)', () => {
    expect(findSecretsInText(`k="${fakeJwt({ role: 'anon', iss: 'supabase' })}"`)).toEqual([])
  })

  it('flags a new-style Supabase secret key', () => {
    expect(findSecretsInText('k="sb_secret_AbCdEf0123456789xyz"')).toEqual([
      expect.objectContaining({ kind: 'supabase-secret-key' }),
    ])
  })

  it('flags a legacy service_role JWT', () => {
    expect(findSecretsInText(`k="${fakeJwt({ role: 'service_role', iss: 'supabase' })}"`)).toEqual([
      expect.objectContaining({ kind: 'service-role-jwt' }),
    ])
  })

  it('flags a PEM private key (e.g. a VAPID or signing key)', () => {
    expect(findSecretsInText('-----BEGIN PRIVATE KEY-----\nMIIE...')).toEqual([
      expect.objectContaining({ kind: 'private-key' }),
    ])
  })

  it('ignores JWT-shaped strings that are not valid JSON', () => {
    expect(findSecretsInText('eyJhbGciOi.notjson.sig')).toEqual([])
  })

  it('never echoes the full secret back (findings are redacted)', () => {
    const [finding] = findSecretsInText('k="sb_secret_AbCdEf0123456789xyz"')
    expect(finding?.preview).not.toContain('0123456789xyz')
  })
})
