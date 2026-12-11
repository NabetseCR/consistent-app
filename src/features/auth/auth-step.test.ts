import { describe, expect, it } from 'vitest'
import { resolveAuthStep } from './auth-step'

describe('resolveAuthStep', () => {
  it('asks to sign in when there is no session', () => {
    expect(resolveAuthStep({ hasSession: false, currentLevel: null, nextLevel: null })).toBe(
      'signed-out',
    )
  })

  it('forces TOTP enrollment for an aal1 session with no verified factor', () => {
    expect(resolveAuthStep({ hasSession: true, currentLevel: 'aal1', nextLevel: 'aal1' })).toBe(
      'enroll',
    )
  })

  it('asks for a TOTP code for an aal1 session that has a verified factor', () => {
    expect(resolveAuthStep({ hasSession: true, currentLevel: 'aal1', nextLevel: 'aal2' })).toBe(
      'challenge',
    )
  })

  it('lets an aal2 session into the app', () => {
    expect(resolveAuthStep({ hasSession: true, currentLevel: 'aal2', nextLevel: 'aal2' })).toBe(
      'ready',
    )
  })

  it('fails closed: a session with an unknown level is treated as needing a challenge, never ready', () => {
    expect(resolveAuthStep({ hasSession: true, currentLevel: null, nextLevel: 'aal2' })).toBe(
      'challenge',
    )
    expect(resolveAuthStep({ hasSession: true, currentLevel: null, nextLevel: null })).toBe('enroll')
  })
})
