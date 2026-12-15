import { afterEach, describe, expect, it, vi } from 'vitest'
import { loggedCleaningStartsAt } from './cleaning'

describe('loggedCleaningStartsAt', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  // Bug: a cleaning logged for today at 08:52 was stored at 09:00, i.e. in the
  // future, so dental_status (which counts cleanings already done) ignored it
  // until 9 a.m.
  it('places a cleaning logged for today at or before now, even early in the morning', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 15, 0, 5)) // 00:05 local
    const today = new Date().toLocaleDateString('en-CA')
    expect(new Date(loggedCleaningStartsAt(today)).getTime()).toBeLessThanOrEqual(Date.now())
  })

  it('keeps the chosen local date', () => {
    const at = new Date(loggedCleaningStartsAt('2026-06-10'))
    expect(at.toLocaleDateString('en-CA')).toBe('2026-06-10')
  })
})
