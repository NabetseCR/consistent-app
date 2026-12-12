import { Navigate, type RouteObject } from 'react-router'
import type { AuthService } from '@/features/auth/auth-service'
import { FinancesLayout, FinancesPlaceholder } from '@/features/finances/FinancesLayout'
import { AppLayout } from './AppLayout'
import { HomePage } from './HomePage'

/** Finance screens, in nav order. Real screens replace the placeholders in later PRs. */
export const financeScreens = [
  { path: 'setup', label: 'Setup' },
  { path: 'transactions', label: 'Transactions' },
  { path: 'budget', label: 'Budget' },
  { path: 'goals', label: 'Goals' },
  { path: 'debts', label: 'Debts' },
] as const

/** Route tree for the data router. Mounted only once AuthGate has an aal2 session. */
export function appRoutes(authService: AuthService): RouteObject[] {
  return [
    {
      element: <AppLayout authService={authService} />,
      children: [
        { index: true, element: <HomePage authService={authService} /> },
        {
          path: 'finances',
          element: <FinancesLayout screens={financeScreens} />,
          children: [
            { index: true, element: <Navigate to="transactions" replace /> },
            ...financeScreens.map(({ path, label }) => ({ path, element: <FinancesPlaceholder title={label} /> })),
          ],
        },
        { path: '*', element: <p role="alert">Page not found.</p> },
      ],
    },
  ]
}
