import { describe, expect, it } from 'vitest'
import { timezoneToAdopt } from './timezone'

describe('timezoneToAdopt', () => {
  it("adopts the device's zone while the profile is still on the UTC default", () => {
    expect(timezoneToAdopt('UTC', 'America/Costa_Rica')).toBe('America/Costa_Rica')
  })

  it('never overwrites a zone that was already set', () => {
    expect(timezoneToAdopt('America/Costa_Rica', 'Asia/Manila')).toBeNull()
  })

  it('does nothing when the device is on UTC or reports no zone', () => {
    expect(timezoneToAdopt('UTC', 'UTC')).toBeNull()
    expect(timezoneToAdopt('UTC', undefined)).toBeNull()
  })
})
