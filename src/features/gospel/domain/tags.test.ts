import { describe, expect, it } from 'vitest'
import { parseTags } from './tags'

describe('parseTags', () => {
  it('splits on commas, lowercases, drops # and duplicates', () => {
    expect(parseTags('#Faith, prayer , faith,,')).toEqual(['faith', 'prayer'])
  })

  it('joins words inside one tag with a dash', () => {
    expect(parseTags('Second Coming')).toEqual(['second-coming'])
  })

  it('keeps at most 20 tags of at most 30 characters (the database allows 20)', () => {
    expect(parseTags(Array.from({ length: 25 }, (_, i) => `t${i}`).join(','))).toHaveLength(20)
    expect(parseTags('x'.repeat(40))).toEqual(['x'.repeat(30)])
  })

  it('is empty for blank input', () => {
    expect(parseTags('  ')).toEqual([])
  })
})
