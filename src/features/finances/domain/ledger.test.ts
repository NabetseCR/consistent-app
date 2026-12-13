import { describe, expect, it } from 'vitest'
import { monthBounds, rateFor, shiftMonth } from './ledger'

const rates = [
  { currency: 'CRC', rate_to_base: '0.001923', valid_from: '2026-12-10' },
  { currency: 'CRC', rate_to_base: '0.002000', valid_from: '2026-11-01' },
  { currency: 'PHP', rate_to_base: '0.017094', valid_from: '2026-12-01' },
]

describe('rateFor', () => {
  it('is exactly 1 for the base currency', () => {
    expect(rateFor(rates, 'USD', '2026-12-13', 'USD')).toEqual({ rate_to_base: '1', valid_from: null })
  })

  it('picks the latest rate valid on the date', () => {
    expect(rateFor(rates, 'CRC', '2026-12-13', 'USD')).toEqual({ rate_to_base: '0.001923', valid_from: '2026-12-10' })
    expect(rateFor(rates, 'CRC', '2026-12-10', 'USD')?.valid_from).toBe('2026-12-10')
    expect(rateFor(rates, 'CRC', '2026-12-09', 'USD')).toEqual({ rate_to_base: '0.002000', valid_from: '2026-11-01' })
  })

  it('returns null when no rate is valid yet', () => {
    expect(rateFor(rates, 'CRC', '2026-10-31', 'USD')).toBeNull()
    expect(rateFor(rates, 'PHP', '2026-11-30', 'USD')).toBeNull()
  })

  it('does not depend on input order', () => {
    expect(rateFor([...rates].reverse(), 'CRC', '2026-12-13', 'USD')?.valid_from).toBe('2026-12-10')
  })
})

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
