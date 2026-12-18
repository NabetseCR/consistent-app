/** TanStack Query keys shared by every finance screen, so Setup edits refresh Transactions. */
export const financeKeys = {
  catalog: ['finances', 'catalog'],
  accounts: ['finances', 'accounts'],
  rates: ['finances', 'rates'],
  goals: ['finances', 'goals'],
  debts: ['finances', 'debts'],
  recurring: ['finances', 'recurring'],
  month: (month: string) => ['finances', 'transactions', month],
  budget: (month: string) => ['finances', 'budget', month],
  /** Under 'trips' on purpose: invalidating ['trips'] after a trip edit refreshes the picker too. */
  tripOptions: ['trips', 'options'],
} as const
