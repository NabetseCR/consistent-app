import { describe, expect, it } from 'vitest'
import { averageChange, parseDecimal } from './body'

describe('parseDecimal', () => {
  it.each([['80', 80], ['80.5', 80.5], ['80,5', 80.5], [' 80.25 ', 80.25]])('reads %j (a comma is a decimal point on many phones)', (text, n) => {
    expect(parseDecimal(text)).toBe(n)
  })
  it.each(['', 'abc', '1,2,3', '-5', '1e3'])('rejects %j', (text) => expect(parseDecimal(text)).toBeNull())
})

describe('averageChange', () => {
  const point = (measured_on: string, week_avg: number) => ({ measured_on, week_avg })
  it('needs two days', () => expect(averageChange([point('2026-12-01', 80)])).toBeNull())
  it('words a loss, a gain and no change between the first and last averages', () => {
    expect(averageChange([point('2026-12-01', 82.3), point('2026-12-05', 90), point('2026-12-20', 81)])).toEqual({ since: '2026-12-01', text: 'down 1.3 kg' })
    expect(averageChange([point('2026-12-01', 80), point('2026-12-20', 80.4)])?.text).toBe('up 0.4 kg')
    expect(averageChange([point('2026-12-01', 80), point('2026-12-20', 80)])?.text).toBe('no change')
  })
})
