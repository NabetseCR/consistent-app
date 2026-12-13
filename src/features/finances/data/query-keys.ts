/** TanStack Query keys shared by every finance screen, so Setup edits refresh Transactions. */
export const financeKeys = {
  catalog: ['finances', 'catalog'],
  accounts: ['finances', 'accounts'],
  rates: ['finances', 'rates'],
  month: (month: string) => ['finances', 'transactions', month],
  budget: (month: string) => ['finances', 'budget', month],
} as const
