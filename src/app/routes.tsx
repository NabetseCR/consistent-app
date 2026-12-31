import { Navigate, useParams, type RouteObject } from 'react-router'
import type { AuthService } from '@/features/auth/auth-service'
import { BudgetPage } from '@/features/finances/budget/BudgetPage'
import { createAccountsRepo } from '@/features/finances/data/accounts-repo'
import { createBankRepo } from '@/features/finances/data/bank-repo'
import { createBudgetRepo } from '@/features/finances/data/budget-repo'
import { createDebtsRepo } from '@/features/finances/data/debts-repo'
import { createGoalsRepo } from '@/features/finances/data/goals-repo'
import { createCatalogRepo } from '@/features/finances/data/catalog-repo'
import { createRatesRepo } from '@/features/finances/data/rates-repo'
import { createTransactionsRepo } from '@/features/finances/data/transactions-repo'
import { DebtsPage } from '@/features/finances/debts/DebtsPage'
import { createInsightsRepo } from '@/features/finances/data/insights-repo'
import { InsightsPage } from '@/features/finances/insights/InsightsPage'
import { createReviewsRepo } from '@/features/finances/data/reviews-repo'
import { createRecurringRepo } from '@/features/finances/data/recurring-repo'
import { createTransfersRepo } from '@/features/finances/data/transfers-repo'
import { RecurringPage } from '@/features/finances/recurring/RecurringPage'
import { AreaLayout } from '@/components/AreaLayout'
import { GoalsPage } from '@/features/finances/goals/GoalsPage'
import { AccountsSection } from '@/features/finances/setup/AccountsSection'
import { RatesSection } from '@/features/finances/setup/RatesSection'
import { SetupPage } from '@/features/finances/setup/SetupPage'
import { TransactionsPage } from '@/features/finances/transactions/TransactionsPage'
import { createJournalRepo } from '@/features/gospel/data/journal-repo'
import { createPlansRepo } from '@/features/gospel/data/plans-repo'
import { createStudyRepo } from '@/features/gospel/data/study-repo'
import { JournalPage } from '@/features/gospel/journal/JournalPage'
import { PlansPage } from '@/features/gospel/plans/PlansPage'
import { StudyPage } from '@/features/gospel/study/StudyPage'
import { BodyPage } from '@/features/health/body/BodyPage'
import { CarePage } from '@/features/health/care/CarePage'
import { createAppointmentsRepo } from '@/features/health/data/appointments-repo'
import { createBodyRepo } from '@/features/health/data/body-repo'
import { createDentalRepo } from '@/features/health/data/dental-repo'
import { createExerciseRepo } from '@/features/health/data/exercise-repo'
import { createHabitsRepo } from '@/features/health/data/habits-repo'
import { createMedicationsRepo } from '@/features/health/data/medications-repo'
import { DentalPage } from '@/features/health/dental/DentalPage'
import { ExercisePage } from '@/features/health/exercise/ExercisePage'
import { HabitsPage } from '@/features/health/habits/HabitsPage'
import { createBookingsRepo } from '@/features/trips/data/bookings-repo'
import { createPackingRepo } from '@/features/trips/data/packing-repo'
import { createTripsRepo } from '@/features/trips/data/trips-repo'
import { sortTrips } from '@/features/trips/domain/trip-dates'
import type { TripOptionsRepo } from '@/features/finances/data/trip-options'
import { TripsPage } from '@/features/trips/list/TripsPage'
import { TripPage } from '@/features/trips/trip/TripPage'
import { supabase } from '@/lib/supabase'
import { AppLayout } from './AppLayout'
import { BankHomeCard } from '@/features/dashboard/BankHomeCard'
import { GospelCard } from '@/features/dashboard/GospelCard'
import { MoneyCard } from '@/features/dashboard/MoneyCard'
import { RecurringCard } from '@/features/dashboard/RecurringCard'
import { TripCard } from '@/features/dashboard/TripCard'
import { createBrowserPushDevice } from '@/features/reminders/push-device'
import { createPushRepo } from '@/features/reminders/push-repo'
import { RemindersCard } from '@/features/reminders/RemindersCard'
import { TodayCard } from '@/features/dashboard/TodayCard'
import { HomePage } from './HomePage'

/** Finance screens, in nav order. Real screens replace the placeholders in later PRs. */
export const financeScreens = [
  { path: 'setup', label: 'Setup' },
  { path: 'transactions', label: 'Transactions' },
  { path: 'recurring', label: 'Recurring' },
  { path: 'budget', label: 'Budget' },
  { path: 'goals', label: 'Goals' },
  { path: 'debts', label: 'Debts' },
  { path: 'insights', label: 'Insights' },
] as const

/** Gospel screens, in nav order. */
export const gospelScreens = [
  { path: 'study', label: 'Study' },
  { path: 'plans', label: 'Plans' },
  { path: 'journal', label: 'Journal' },
] as const

/** Health screens, in nav order. */
export const healthScreens = [
  { path: 'habits', label: 'Habits' },
  { path: 'exercise', label: 'Exercise' },
  { path: 'body', label: 'Body' },
  { path: 'care', label: 'Care' },
  { path: 'dental', label: 'Dental' },
] as const

const tripsRepo = () => createTripsRepo(supabase)
/** Trips as Finances sees them: current and upcoming first, past last. */
const tripOptions = (): TripOptionsRepo => ({
  load: async () => sortTrips((await tripsRepo().list()).trips).map((t) => ({ id: t.trip_id, name: t.name })),
})

/** Reads :tripId so TripPage itself stays router-free and testable. */
function TripRoute() {
  const { tripId = '' } = useParams()
  return <TripPage key={tripId} repo={tripsRepo()} packing={createPackingRepo(supabase)} bookings={createBookingsRepo(supabase)} tripId={tripId} />
}

const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** Route tree for the data router. Mounted only once AuthGate has an aal2 session. */
export function appRoutes(authService: AuthService): RouteObject[] {
  return [
    {
      element: <AppLayout authService={authService} />,
      children: [
        {
          index: true,
          element: (
            <HomePage authService={authService}>
              <TodayCard
                medications={createMedicationsRepo(supabase)}
                appointments={createAppointmentsRepo(supabase)}
                habits={createHabitsRepo(supabase, deviceTimezone())}
              />
              <BankHomeCard bank={createBankRepo(supabase)} />
              <RecurringCard recurring={createRecurringRepo(supabase)} />
              <MoneyCard budget={createBudgetRepo(supabase)} catalog={createCatalogRepo(supabase)} accounts={createAccountsRepo(supabase)} />
              <GospelCard study={createStudyRepo(supabase)} plans={createPlansRepo(supabase)} />
              <TripCard trips={tripsRepo()} />
              <RemindersCard
                device={createBrowserPushDevice()}
                repo={createPushRepo(supabase)}
                vapidKey={import.meta.env.VITE_VAPID_PUBLIC_KEY ?? ''}
              />
            </HomePage>
          ),
        },
        {
          path: 'finances',
          element: <AreaLayout title="Finances" screens={financeScreens} />,
          children: [
            { index: true, element: <Navigate to="transactions" replace /> },
            {
              path: 'setup',
              element: (
                <SetupPage repo={createCatalogRepo(supabase)}>
                  <AccountsSection repo={createAccountsRepo(supabase)} rates={createRatesRepo(supabase)} bank={createBankRepo(supabase)} />
                  <RatesSection repo={createRatesRepo(supabase)} />
                </SetupPage>
              ),
            },
            {
              path: 'transactions',
              element: (
                <TransactionsPage
                  repo={createTransactionsRepo(supabase)}
                  catalog={createCatalogRepo(supabase)}
                  accounts={createAccountsRepo(supabase)}
                  rates={createRatesRepo(supabase)}
                  goals={createGoalsRepo(supabase)}
                  debts={createDebtsRepo(supabase)}
                  trips={tripOptions()}
                  recurring={createRecurringRepo(supabase)}
                  transfers={createTransfersRepo(supabase)}
                  bank={createBankRepo(supabase)}
                />
              ),
            },
            {
              path: 'recurring',
              element: (
                <RecurringPage
                  repo={createRecurringRepo(supabase)}
                  catalog={createCatalogRepo(supabase)}
                  accounts={createAccountsRepo(supabase)}
                  debts={createDebtsRepo(supabase)}
                  goals={createGoalsRepo(supabase)}
                />
              ),
            },
            {
              path: 'budget',
              element: <BudgetPage repo={createBudgetRepo(supabase)} catalog={createCatalogRepo(supabase)} />,
            },
            { path: 'goals', element: <GoalsPage repo={createGoalsRepo(supabase)} /> },
            { path: 'debts', element: <DebtsPage repo={createDebtsRepo(supabase)} /> },
            {
              path: 'insights',
              element: (
                <InsightsPage
                  repo={createInsightsRepo(supabase)}
                  analysis={{ reviews: createReviewsRepo(supabase), budget: createBudgetRepo(supabase), catalog: createCatalogRepo(supabase) }}
                />
              ),
            },
          ],
        },
        {
          path: 'health',
          element: <AreaLayout title="Health" screens={healthScreens} />,
          children: [
            { index: true, element: <Navigate to="habits" replace /> },
            { path: 'habits', element: <HabitsPage repo={createHabitsRepo(supabase, deviceTimezone())} /> },
            { path: 'exercise', element: <ExercisePage repo={createExerciseRepo(supabase)} /> },
            { path: 'body', element: <BodyPage repo={createBodyRepo(supabase, deviceTimezone())} /> },
            { path: 'care', element: <CarePage medications={createMedicationsRepo(supabase)} appointments={createAppointmentsRepo(supabase)} /> },
            { path: 'dental', element: <DentalPage repo={createDentalRepo(supabase)} /> },
          ],
        },
        {
          path: 'trips',
          children: [
            { index: true, element: <TripsPage repo={tripsRepo()} rates={createRatesRepo(supabase)} /> },
            { path: ':tripId', element: <TripRoute /> },
          ],
        },
        {
          path: 'gospel',
          element: <AreaLayout title="Gospel" screens={gospelScreens} />,
          children: [
            { index: true, element: <Navigate to="study" replace /> },
            { path: 'study', element: <StudyPage repo={createStudyRepo(supabase)} /> },
            { path: 'plans', element: <PlansPage repo={createPlansRepo(supabase)} /> },
            { path: 'journal', element: <JournalPage repo={createJournalRepo(supabase)} /> },
          ],
        },
        { path: '*', element: <p role="alert">Page not found.</p> },
      ],
    },
  ]
}
