// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { authorize, deliver, testReminder, type PushDeps, type Subscription } from './push-core'

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`

describe('authorize', () => {
  it('accepts a verified user with an aal2 session', () => {
    expect(authorize(jwt({ sub: 'u-1', aal: 'aal2' }), 'u-1')).toEqual({ ok: true, ownerId: 'u-1' })
  })

  it('refuses an aal1 session, like every table does', () => {
    expect(authorize(jwt({ sub: 'u-1', aal: 'aal1' }), 'u-1')).toEqual({ ok: false, status: 403, error: 'mfa_required' })
  })

  it('refuses a token whose subject is not the verified user', () => {
    expect(authorize(jwt({ sub: 'u-2', aal: 'aal2' }), 'u-1')).toEqual({ ok: false, status: 401, error: 'unauthorized' })
  })

  it('refuses garbage', () => {
    expect(authorize('not-a-jwt', 'u-1')).toEqual({ ok: false, status: 401, error: 'unauthorized' })
  })
})

function fakeDeps(subs: Subscription[], outcome: (s: Subscription) => Awaited<ReturnType<PushDeps['send']>>) {
  const sent: string[] = []
  const removed: string[][] = []
  const deps: PushDeps = {
    subscriptions: async () => subs,
    send: async (s, payload) => {
      sent.push(`${s.id}:${payload.tag}`)
      return outcome(s)
    },
    remove: async (ids) => {
      removed.push(ids)
    },
  }
  return { deps, sent, removed }
}

const sub = (id: string): Subscription => ({ id, endpoint: `https://push.test/${id}`, p256dh: 'k', auth: 'a' })

describe('deliver', () => {
  it('sends to every device and prunes the ones the push service says are gone', async () => {
    const { deps, sent, removed } = fakeDeps([sub('phone'), sub('old'), sub('flaky')], (s) =>
      s.id === 'old' ? { ok: false, status: 410 } : s.id === 'flaky' ? { ok: false, status: 500 } : { ok: true },
    )
    expect(await deliver(deps, 'u-1', testReminder)).toEqual({ sent: 1, removed: 1, failed: 1 })
    expect(sent).toEqual(['phone:test', 'old:test', 'flaky:test'])
    expect(removed).toEqual([['old']])
  })

  it('does nothing without devices', async () => {
    const { deps, removed } = fakeDeps([], () => ({ ok: true }))
    expect(await deliver(deps, 'u-1', testReminder)).toEqual({ sent: 0, removed: 0, failed: 0 })
    expect(removed).toEqual([])
  })
})

describe('testReminder', () => {
  it('is generic: nothing personal on the lock screen', () => {
    expect(testReminder).toEqual({ title: 'ConsistentApp', body: 'Reminders are on for this device.', url: '/', tag: 'test' })
  })
})
