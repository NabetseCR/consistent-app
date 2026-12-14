import { describe, expect, it } from 'vitest'
import { addDays, monthBounds, monthGrid, shiftMonth, weekStart } from './month'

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

describe('monthGrid', () => {
  it('lays a month out in Sunday-first weeks, padding with null', () => {
    const weeks = monthGrid('2026-12') // 1 December 2026 is a Tuesday
    expect(weeks).toHaveLength(5)
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weeks[4]).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null])
  })

  it('handles leap years and months starting on Sunday', () => {
    expect(monthGrid('2028-02').flat().filter(Boolean)).toHaveLength(29)
    expect(monthGrid('2026-02')[0]?.[0]).toBe('2026-02-01') // 1 February 2026 is a Sunday
  })
})

describe('weeks', () => {
  it('finds the Sunday that starts a date\'s week', () => {
    expect(weekStart('2026-12-12')).toBe('2026-12-06') // Saturday
    expect(weekStart('2026-12-13')).toBe('2026-12-13') // Sunday
    expect(weekStart('2027-01-02')).toBe('2026-12-27') // across the year
  })

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-27', 7)).toBe('2027-01-03')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})
