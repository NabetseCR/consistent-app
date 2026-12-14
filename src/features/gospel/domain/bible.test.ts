import { describe, expect, it } from 'vitest'
import { bibleBooks, bookByCode, formatRef } from './bible'

describe('the canon', () => {
  // Same totals as private.bible_books (pgTAP 010), so client and database agree.
  it('has 66 books and 1,189 chapters, Genesis to Revelation', () => {
    expect(bibleBooks).toHaveLength(66)
    expect(bibleBooks.reduce((sum, b) => sum + b.chapters, 0)).toBe(1189)
    expect([bibleBooks[0]?.code, bibleBooks[39]?.code, bibleBooks[65]?.code]).toEqual(['GEN', 'MAT', 'REV'])
  })

  it('has unique codes and names', () => {
    expect(new Set(bibleBooks.map((b) => b.code)).size).toBe(66)
    expect(new Set(bibleBooks.map((b) => b.name)).size).toBe(66)
  })

  it('looks books up by code', () => {
    expect(bookByCode('PSA')).toEqual({ code: 'PSA', name: 'Psalms', chapters: 150 })
    expect(bookByCode('XYZ')).toBeUndefined()
  })
})

describe('formatRef', () => {
  it('formats book, chapter and optional verses', () => {
    expect(formatRef({ book_code: 'JHN', chapter: 3, verses: '16' })).toBe('John 3:16')
    expect(formatRef({ book_code: '1CO', chapter: 13, verses: '4-8, 13' })).toBe('1 Corinthians 13:4-8, 13')
    expect(formatRef({ book_code: 'MRK', chapter: 4, verses: null })).toBe('Mark 4')
  })
})
