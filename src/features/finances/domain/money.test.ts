import { describe, expect, it } from 'vitest'
import { amountInput, baseFromQuote, compareAmounts, formatMoney, parseAmount, parseQuote, shareOf } from './money'

/** ICU uses NBSP / narrow NBSP in some locales; compare with plain spaces. */
const plain = (s: string) => s.replace(/\s/g, ' ')

describe('parseAmount', () => {
  it.each([
    ['25000', 'en-US', '25000.00'],
    ['25,000.5', 'en-US', '25000.50'],
    ['1,234,567.89', 'en-US', '1234567.89'],
    ['  12.3 ', 'en-US', '12.30'],
    ['.5', 'en-US', '0.50'],
    ['0', 'en-US', '0.00'],
    ['007.10', 'en-US', '7.10'],
    ['1.234,56', 'de-DE', '1234.56'],
    ['1234,5', 'de-DE', '1234.50'],
    ['1\u00a0234,56', 'es-CR', '1234.56'],
    ['1 234,56', 'es-CR', '1234.56'],
    ['999999999999.99', 'en-US', '999999999999.99'],
  ])('parses %j in %s as %s', (input, locale, expected) => {
    expect(parseAmount(input, locale)).toEqual({ ok: true, value: expected })
  })

  it('keeps decimal digits exact (no 0.1 + 0.2 float drift)', () => {
    expect(parseAmount('0.30', 'en-US')).toEqual({ ok: true, value: '0.30' })
  })

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['-5', 'negative'],
    ['-0.01', 'negative'],
    ['abc', 'invalid'],
    ['NaN', 'invalid'],
    ['Infinity', 'invalid'],
    ['1e5', 'invalid'],
    ['$5', 'invalid'],
    ['1.2.3', 'invalid'],
    ['1,5', 'invalid'], // en-US: a misplaced group separator, not 15
    ['12,34,567', 'invalid'],
    ['1.234', 'too_many_decimals'],
    ['0.001', 'too_many_decimals'],
    ['1000000000000', 'too_large'],
    ['1,000,000,000,000.00', 'too_large'],
  ])('rejects %j as %s', (input, error) => {
    expect(parseAmount(input, 'en-US')).toEqual({ ok: false, error })
  })

  it('treats "." as a group separator in de-DE', () => {
    expect(parseAmount('1.5', 'de-DE')).toEqual({ ok: false, error: 'invalid' })
  })
})

describe('formatMoney', () => {
  it('formats USD', () => {
    expect(formatMoney('25000.00', 'USD', 'en-US')).toBe('$25,000.00')
  })

  it('formats CRC', () => {
    expect(plain(formatMoney('25000.00', 'CRC', 'es-CR'))).toBe('₡25 000,00')
  })

  it('formats PHP', () => {
    expect(formatMoney('25000.00', 'PHP', 'en-PH')).toBe('₱25,000.00')
  })

  it('always shows two decimals', () => {
    expect(formatMoney('7', 'USD', 'en-US')).toBe('$7.00')
  })

  it('formats negatives (balances can be negative)', () => {
    expect(formatMoney('-12.50', 'USD', 'en-US')).toBe('-$12.50')
  })

  it('formats beyond float precision without loss', () => {
    expect(formatMoney('999999999999.99', 'USD', 'en-US')).toBe('$999,999,999,999.99')
  })

  it('rejects a non-decimal amount', () => {
    expect(() => formatMoney('NaN', 'USD', 'en-US')).toThrow()
    expect(() => formatMoney('1e3', 'USD', 'en-US')).toThrow()
  })
})

describe('baseFromQuote (amount ÷ the rate as typed)', () => {
  it('divides by "1 base = N foreign" exactly', () => {
    expect(baseFromQuote('150.00', '150')).toBe('1.00') // 1 USD = 150 JPY
    expect(baseFromQuote('1000000.00', '150')).toBe('6666.67') // the old 6-decimal inverse gave 6667.00
    expect(baseFromQuote('1000000.00', '16000')).toBe('62.50') // the old inverse gave 63.00
    expect(baseFromQuote('1000000.00', '520')).toBe('1923.08') // the old inverse gave 1923.00
    expect(baseFromQuote('12500.00', '500')).toBe('25.00')
  })

  it('handles quotes below 1 and with decimals', () => {
    expect(baseFromQuote('80.00', '0.8')).toBe('100.00') // 1 USD = 0.8 EUR
    expect(baseFromQuote('58.50', '58.5')).toBe('1.00')
    expect(baseFromQuote('100.00', '0.006667')).toBe('14999.25') // 1 JPY = 0.006667 USD
  })

  it('rounds half away from zero, like Postgres round(numeric)', () => {
    expect(baseFromQuote('0.05', '10')).toBe('0.01') // 0.005
    expect(baseFromQuote('0.04', '10')).toBe('0.00') // 0.004
    expect(baseFromQuote('1.00', '3')).toBe('0.33')
    expect(baseFromQuote('2.00', '3')).toBe('0.67')
  })

  it('stays exact beyond float precision (numeric(14,2) range)', () => {
    expect(baseFromQuote('999999999999.99', '1')).toBe('999999999999.99')
    expect(baseFromQuote('999999999999.99', '0.5')).toBe('1999999999999.98')
  })

  it.each([
    ['abc', '1'],
    ['1.234', '1'],
    ['1.00', '0'],
    ['1.00', '-2'],
    ['1.00', 'NaN'],
    ['1.00', '1e3'],
  ])('rejects amount %j with quote %j', (amount, quote) => {
    expect(() => baseFromQuote(amount, quote)).toThrow()
  })
})

describe('parseQuote (a rate as typed: 1 base = N foreign)', () => {
  it('keeps what was typed, without inverting it', () => {
    expect(parseQuote('520')).toBe('520')
    expect(parseQuote(' 58.5 ')).toBe('58.5')
    expect(parseQuote('0.006667')).toBe('0.006667')
    expect(parseQuote('150.000000')).toBe('150.000000')
  })

  it.each(['0', '0.000000', '-520', 'abc', '1e3', '', '0.0000001', '1234567890123'])('rejects %j', (quote) => {
    expect(() => parseQuote(quote)).toThrow()
  })
})

describe('shareOf (bar widths only)', () => {
  it('gives part / whole as a fraction for drawing', () => {
    expect(shareOf('25.00', '100.00')).toBe(0.25)
    expect(shareOf('48.08', '100.00')).toBeCloseTo(0.4808, 10)
    expect(shareOf('150.00', '100.00')).toBe(1.5) // over budget: caller caps the bar
  })

  it('is exact for cents that floats cannot add (0.1 + 0.2)', () => {
    expect(shareOf('0.30', '0.30')).toBe(1)
  })

  it('returns null when there is nothing to compare against', () => {
    expect(shareOf('10.00', '0.00')).toBeNull()
    expect(shareOf('0.00', '0')).toBeNull()
  })

  it('rejects non-decimal input', () => {
    expect(() => shareOf('abc', '1')).toThrow()
  })
})

describe('compareAmounts (sorting)', () => {
  it('orders exact decimals', () => {
    expect(['40.00', '350.10', '-5.00', '350.09'].sort(compareAmounts)).toEqual(['-5.00', '40.00', '350.09', '350.10'])
    expect(compareAmounts('1', '1.00')).toBe(0)
  })
})

describe('amountInput (pre-filling an edit)', () => {
  it("writes a stored amount with the locale's decimal separator and no grouping", () => {
    expect(amountInput('1234567.50', 'en-US')).toBe('1234567.50')
    expect(amountInput('1234567.50', 'es-CR')).toBe('1234567,50')
    expect(amountInput('1234567.50', 'de-DE')).toBe('1234567,50')
  })

  it('round-trips through parseAmount in every locale', () => {
    for (const locale of ['en-US', 'es-CR', 'de-DE', 'fr-FR', 'en-IN']) {
      for (const amount of ['0.05', '12.00', '1234567.89']) {
        expect(parseAmount(amountInput(amount, locale), locale)).toEqual({ ok: true, value: amount })
      }
    }
  })
})
