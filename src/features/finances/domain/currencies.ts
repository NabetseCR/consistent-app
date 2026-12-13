/** Currencies the owner uses (finance model Q1): paid in USD, spends CRC, family in PHP. */
export const supportedCurrencies = ['USD', 'CRC', 'PHP'] as const
export type Currency = (typeof supportedCurrencies)[number]

export const accountKinds = ['checking', 'savings', 'cash', 'credit'] as const
export type AccountKind = (typeof accountKinds)[number]

export const accountKindLabel = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1)
