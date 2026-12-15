import { describe, expect, it } from 'vitest'
import { currencyChoices, isCurrencyCode } from './currencies'

const rate = (currency: string) => ({ currency })

describe('currencyChoices', () => {
  it('lists home first, then the usual currencies, then every rated one alphabetically, once each', () => {
    expect(currencyChoices('USD', [rate('JPY'), rate('CRC'), rate('EUR'), rate('JPY')])).toEqual(['USD', 'CRC', 'PHP', 'EUR', 'JPY'])
  })

  it('puts a different home currency first', () => {
    expect(currencyChoices('CRC', [])).toEqual(['CRC', 'USD', 'PHP'])
  })
})

describe('isCurrencyCode', () => {
  it.each(['JPY', 'EUR', 'CRC'])('accepts the ISO 4217 code %s', (code) => {
    expect(isCurrencyCode(code)).toBe(true)
  })

  it.each(['ZZZ', 'jpy', 'EURO', ''])('rejects %j', (code) => {
    expect(isCurrencyCode(code)).toBe(false)
  })
})
