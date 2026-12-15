/**
 * Currencies the owner always uses (finance model Q1): paid in USD, spends
 * CRC, family in PHP. Any other currency becomes available once it has an
 * exchange rate (Setup), so the app can always convert what is logged.
 */
export const supportedCurrencies = ['USD', 'CRC', 'PHP'] as const
export type Currency = (typeof supportedCurrencies)[number]

const isoCodes = new Set(Intl.supportedValuesOf('currency'))
/** Every ISO 4217 code the browser knows, A–Z: suggestions for a new rate. */
export const allCurrencyCodes = [...isoCodes].sort()
export const isCurrencyCode = (code: string) => isoCodes.has(code)

/** Picker order: home, then the usual ones, then every rated currency A–Z, each once. */
export function currencyChoices(base: string, rates: readonly { currency: string }[]): string[] {
  const usual = [base, ...supportedCurrencies.filter((c) => c !== base)]
  const rated = [...new Set(rates.map((r) => r.currency))].filter((c) => !usual.includes(c)).sort()
  return [...usual, ...rated]
}

export const accountKinds = ['checking', 'savings', 'cash', 'credit'] as const
export type AccountKind = (typeof accountKinds)[number]

export const accountKindLabel = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1)
