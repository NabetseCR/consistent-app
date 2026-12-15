// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { authorize, deliver, deliverDue, isSecretKey, testReminder, type DueReminder, type PushDeps, type Subscription } from './push-core'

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

describe('isSecretKey', () => {
  it('matches any of the project secret keys, and nothing else', () => {
    expect(isSecretKey('key-abc', ['key-xyz', 'key-abc'])).toBe(true)
    expect(isSecretKey('key-ab', ['key-abc'])).toBe(false)
    expect(isSecretKey('public-abc', ['key-abc'])).toBe(false)
    expect(isSecretKey('', ['key-abc', ''])).toBe(false)
    expect(isSecretKey(null, ['key-abc'])).toBe(false)
  })
})

describe('deliverDue', () => {
  it('sends each due reminder to its owner’s devices and adds up the results', async () => {
    const { deps, sent } = fakeDeps([sub('phone')], () => ({ ok: true }))
    const due: DueReminder[] = [
      { owner_id: 'u-1', kind: 'dose', title: 'ConsistentApp', body: '2 medications due at 08:00', url: '/', tag: 'dose-1' },
      { owner_id: 'u-1', kind: 'appointment', title: 'ConsistentApp', body: 'Appointment today at 10:15', url: '/health/care', tag: 'appointment-a-1' },
    ]
    expect(await deliverDue(deps, due)).toEqual({ reminders: 2, sent: 2, removed: 0, failed: 0 })
    expect(sent).toEqual(['phone:dose-1', 'phone:appointment-a-1'])
  })

  it('does nothing when nothing is due', async () => {
    const { deps, sent } = fakeDeps([sub('phone')], () => ({ ok: true }))
    expect(await deliverDue(deps, [])).toEqual({ reminders: 0, sent: 0, removed: 0, failed: 0 })
    expect(sent).toEqual([])
  })
})
