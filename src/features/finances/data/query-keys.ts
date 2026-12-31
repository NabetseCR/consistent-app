/** TanStack Query keys shared by every finance screen, so Setup edits refresh Transactions. */
export const financeKeys = {
  catalog: ['finances', 'catalog'],
  accounts: ['finances', 'accounts'],
  /** Under 'accounts'; also refreshed whenever a transaction changes. */
  balances: ['finances', 'accounts', 'balances'],
  /** Under 'balances': the same refreshes reach the dashboard's totals. */
  balancesInBase: ['finances', 'accounts', 'balances', 'base'],
  rates: ['finances', 'rates'],
  goals: ['finances', 'goals'],
  debts: ['finances', 'debts'],
  health: ['finances', 'insights', 'health'],
  distribution: ['finances', 'insights', 'distribution'],
  projection: ['finances', 'insights', 'projection'],
  review: ['finances', 'insights', 'review'],
  recurring: ['finances', 'recurring'],
  /** Under 'recurring', so editing an item refreshes what is due. */
  due: (today: string) => ['finances', 'recurring', 'due', today],
  month: (month: string) => ['finances', 'transactions', month],
  /** Under 'transactions', so the page's refresh after any change reloads them. */
  transfers: (month: string) => ['finances', 'transactions', 'transfers', month],
  /** Under 'transactions': any change there can settle a bank email. */
  bank: ['finances', 'transactions', 'bank'],
  /** Under 'accounts', whose settings they are. */
  bankCards: ['finances', 'accounts', 'bank-cards'],
  budget: (month: string) => ['finances', 'budget', month],
  /** Under 'trips' on purpose: invalidating ['trips'] after a trip edit refreshes the picker too. */
  tripOptions: ['trips', 'options'],
} as const
