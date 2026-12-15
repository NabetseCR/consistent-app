// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

type Listener = (event: unknown) => void

/** Loads public/push-sw.js into a fake service worker global and returns its listeners. */
function load() {
  const listeners: Record<string, Listener> = {}
  const win = { focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) }
  const self = {
    addEventListener: (type: string, fn: Listener) => (listeners[type] = fn),
    registration: { showNotification: vi.fn(async () => {}) },
    clients: { matchAll: vi.fn(async () => [] as unknown[]), openWindow: vi.fn(async () => {}) },
  }
  runInNewContext(readFileSync('public/push-sw.js', 'utf8'), { self })
  const fire = async (type: string, event: object) => {
    let done: Promise<unknown> = Promise.resolve()
    const listener = listeners[type]
    if (!listener) throw new Error(`push-sw.js registers no ${type} listener`)
    listener({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
  }
  return { self, win, fire }
}

const pushOf = (data: unknown) => ({ data: { json: () => data } })

describe('push-sw (public/push-sw.js)', () => {
  it('shows the pushed reminder', async () => {
    const { self, fire } = load()
    await fire('push', pushOf({ title: 'ConsistentApp', body: 'Medication due at 08:00', url: '/health/care', tag: 'dose-1' }))
    expect(self.registration.showNotification).toHaveBeenCalledWith('ConsistentApp', {
      body: 'Medication due at 08:00',
      tag: 'dose-1',
      icon: '/pwa-192x192.png',
      data: { url: '/health/care' },
    })
  })

  it('still shows something for a malformed push (iOS revokes push after silent ones)', async () => {
    const { self, fire } = load()
    await fire('push', {
      data: {
        json: () => {
          throw new SyntaxError('bad')
        },
      },
    })
    expect(self.registration.showNotification).toHaveBeenCalledWith('ConsistentApp', expect.objectContaining({ data: { url: '/' } }))
  })

  it('opens only paths in this app, never another site', async () => {
    const { self, fire } = load()
    // eslint-disable-next-line no-script-url -- the attack being tested
    for (const url of ['https://evil.test/', '//evil.test/x', 'javascript:alert(1)', 42]) {
      await fire('notificationclick', { notification: { close: vi.fn(), data: { url } } })
      expect(self.clients.openWindow).toHaveBeenLastCalledWith('/')
    }
  })

  it('focuses the open app on the reminder’s page instead of opening another window', async () => {
    const { self, win, fire } = load()
    self.clients.matchAll.mockResolvedValue([win])
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/health/care' } } })
    expect(win.focus).toHaveBeenCalled()
    expect(win.navigate).toHaveBeenCalledWith('/health/care')
    expect(self.clients.openWindow).not.toHaveBeenCalled()
  })
})
