/**
 * The ONLY place client-side money arithmetic happens.
 *
 * Amounts are decimal strings ("1234.56") exactly as Postgres numeric(14,2)
 * returns them. Nothing here turns an amount into a JS number: floats can't
 * hold 0.1, so math is done in integer minor units with BigInt.
 */

export type ParseError = 'empty' | 'invalid' | 'negative' | 'too_many_decimals' | 'too_large'
export type ParseResult = { ok: true; value: string } | { ok: false; error: ParseError }

const MAX_INTEGER_DIGITS = 12
const DECIMAL = /^-?\d+$|^-?\d+\.\d+$/
const AMOUNT = /^-?\d+$|^-?\d+\.\d{1,2}$/

function separators(locale: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6)
  const group = parts.find((p) => p.type === 'group')?.value ?? ','
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.'
  return { group, decimal }
}

/** Space-like group separators (NBSP, narrow NBSP) are typed as plain spaces. */
const isSpace = (s: string) => /^\s$/.test(s)

/**
 * Parses what the user typed, in their locale, into a non-negative amount
 * with exactly two decimals. Group separators must sit in valid positions,
 * so "1,5" in en-US is rejected rather than read as 15.
 */
export function parseAmount(input: string, locale: string): ParseResult {
  const { group, decimal } = separators(locale)
  let text = input.trim()
  if (text === '') return { ok: false, error: 'empty' }
  if (text.startsWith('-')) return { ok: false, error: 'negative' }

  if (isSpace(group)) text = text.replace(/\s/g, ' ')
  const groupChar = isSpace(group) ? ' ' : group

  const pieces = text.split(decimal)
  if (pieces.length > 2) return { ok: false, error: 'invalid' }
  const [rawInt = '', frac = ''] = pieces

  let int: string
  if (/^\d*$/.test(rawInt)) {
    int = rawInt
  } else {
    const groups = rawInt.split(groupChar)
    const [head = '', ...tail] = groups
    if (!/^\d{1,3}$/.test(head) || tail.length === 0 || !tail.every((g) => /^\d{3}$/.test(g))) {
      return { ok: false, error: 'invalid' }
    }
    int = groups.join('')
  }

  if (!/^\d*$/.test(frac) || (int === '' && frac === '')) return { ok: false, error: 'invalid' }
  if (pieces.length === 2 && frac === '') return { ok: false, error: 'invalid' }
  if (frac.length > 2) return { ok: false, error: 'too_many_decimals' }

  int = int.replace(/^0+(?=\d)/, '') || '0'
  if (int.length > MAX_INTEGER_DIGITS) return { ok: false, error: 'too_large' }

  return { ok: true, value: `${int}.${frac.padEnd(2, '0')}` }
}

/**
 * A stored amount ('1234.50') as the user would type it in this locale
 * ('1234,50' in es-CR), so an edit form pre-fills a value parseAmount accepts.
 * No grouping: the user is about to edit it.
 */
export function amountInput(amount: string, locale: string): string {
  return amount.replace('.', separators(locale).decimal)
}

/** Formats a decimal-string amount. Intl formats the string exactly; no float. */
export function formatMoney(amount: string, currency: string, locale: string): string {
  if (!DECIMAL.test(amount)) throw new RangeError(`Not a decimal amount: ${JSON.stringify(amount)}`)
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount as Intl.StringNumericLiteral)
}

/** A decimal string as a scaled integer: "12.5" → { units: 125n, scale: 1 }. */
function toScaled(value: string): { units: bigint; scale: number } {
  const [int = '', frac = ''] = value.split('.')
  return { units: BigInt(int + frac), scale: frac.length }
}

/**
 * Converts an amount into the base currency: amount × rate, rounded half away
 * from zero to 2 decimals. Computed in integer minor units (BigInt), never floats.
 */
export function toBase(amount: string, rate: string): string {
  if (!AMOUNT.test(amount)) throw new RangeError(`Not a 2-decimal amount: ${JSON.stringify(amount)}`)
  if (!DECIMAL.test(rate) || rate.startsWith('-')) throw new RangeError(`Invalid rate: ${JSON.stringify(rate)}`)

  const a = toScaled(amount)
  const r = toScaled(rate)
  if (r.units === 0n) throw new RangeError('Rate must be greater than zero')

  // product has (a.scale + r.scale) decimals; bring it to 2, rounding half away from zero.
  const product = a.units * r.units
  const drop = a.scale + r.scale - 2
  let cents: bigint
  if (drop <= 0) {
    cents = product * 10n ** BigInt(-drop)
  } else {
    const divisor = 10n ** BigInt(drop)
    const abs = product < 0n ? -product : product
    const rounded = (abs + divisor / 2n) / divisor
    cents = product < 0n ? -rounded : rounded
  }

  const negative = cents < 0n
  const digits = (negative ? -cents : cents).toString().padStart(3, '0')
  const out = `${digits.slice(0, -2)}.${digits.slice(-2)}`
  return negative && cents !== 0n ? `-${out}` : out
}

const RATE_DECIMALS = 6 // fx_rates.rate_to_base is numeric(18,6)

/**
 * People quote "1 USD = 520 CRC"; the database stores CRC → USD (rate_to_base).
 * Inverts the quote exactly in BigInt and rounds half away from zero to 6
 * decimals. Worst case for CRC: ~8 cents on 1,000,000 colones.
 */
export function invertRate(quote: string): string {
  if (!DECIMAL.test(quote) || quote.startsWith('-')) throw new RangeError(`Invalid rate: ${JSON.stringify(quote)}`)
  const q = toScaled(quote)
  if (q.units === 0n) throw new RangeError('Rate must be greater than zero')
  if (q.scale > RATE_DECIMALS) throw new RangeError('Use at most 6 decimals')

  // 1 / (units / 10^scale) = 10^scale / units; scaled by 10^6 for the result's decimals.
  const numerator = 10n ** BigInt(q.scale + RATE_DECIMALS)
  const micro = (2n * numerator + q.units) / (2n * q.units)
  const digits = micro.toString().padStart(RATE_DECIMALS + 1, '0')
  return `${digits.slice(0, -RATE_DECIMALS)}.${digits.slice(-RATE_DECIMALS)}`
}

/** Exact integer cents. numeric(14,2) fits in 2^53, so Number(cents) stays exact. */
function toCents(amount: string): bigint {
  if (!AMOUNT.test(amount)) throw new RangeError(`Not a 2-decimal amount: ${JSON.stringify(amount)}`)
  const { units, scale } = toScaled(amount)
  return units * 10n ** BigInt(2 - scale)
}

/**
 * part / whole as a fraction, for DRAWING only (bar widths, meter fills): never
 * fed back into a money value. Both sides become exact integer cents first, so
 * the only float step is the final division. Null when whole is zero.
 */
export function shareOf(part: string, whole: string): number | null {
  const w = toCents(whole)
  if (w === 0n) return null
  return Number(toCents(part)) / Number(w)
}

/** Sort comparator for 2-decimal amounts, exact (no float parsing). */
export function compareAmounts(a: string, b: string): number {
  const d = toCents(a) - toCents(b)
  return d < 0n ? -1 : d > 0n ? 1 : 0
}
