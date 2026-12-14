import { describe, expect, it } from 'vitest'
import { monthBounds, shiftMonth } from './month'

describe('months', () => {
  it('gives a half-open date range for a month', () => {
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' })
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-03-01' })
  })

  it('moves across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-06', 0)).toBe('2026-06')
  })
})
