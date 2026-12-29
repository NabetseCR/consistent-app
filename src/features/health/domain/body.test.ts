import { describe, expect, it } from 'vitest'
import { parseDecimal } from './body'

describe('parseDecimal', () => {
  it.each([['80', 80], ['80.5', 80.5], ['80,5', 80.5], [' 80.25 ', 80.25]])('reads %j (a comma is a decimal point on many phones)', (text, n) => {
    expect(parseDecimal(text)).toBe(n)
  })
  it.each(['', 'abc', '1,2,3', '-5', '1e3'])('rejects %j', (text) => expect(parseDecimal(text)).toBeNull())
})
