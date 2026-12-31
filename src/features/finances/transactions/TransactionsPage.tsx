import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BankCard } from '../bank/BankCard'
import type { AccountsRepo } from '../data/accounts-repo'
import type { BankRepo } from '../data/bank-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import type { DebtsRepo } from '../data/debts-repo'
import type { GoalsRepo } from '../data/goals-repo'
import { financeKeys } from '../data/query-keys'
import type { RatesRepo } from '../data/rates-repo'
import type { DueDate, RecurringRepo } from '../data/recurring-repo'
import { DueCard } from '../recurring/DueCard'
import type { MonthSummary, Transaction, TransactionsRepo } from '../data/transactions-repo'
import type { TripOptionsRepo } from '../data/trip-options'
import type { TransfersRepo } from '../data/transfers-repo'
import { TransferForm, TransfersCard } from '../transfers/TransfersCard'
import { formatMoney } from '../domain/money'
import { MonthHeading } from '@/components/MonthHeading'
import { monthLabel } from '@/lib/month'
import { TransactionForm, type FormOptions } from './TransactionForm'
import { TransactionList } from './TransactionList'

type Props = {
  repo: TransactionsRepo
  catalog: CatalogRepo
  accounts: AccountsRepo
  rates: RatesRepo
  goals: GoalsRepo
  debts: DebtsRepo
  trips: TripOptionsRepo
  /** When given, recurring dates that are due show above the form. */
  recurring?: RecurringRepo
  /** When given, the month's transfers between accounts show below the form. */
  transfers?: TransfersRepo
  /** When given, what bank emails left to sort or check shows first. */
  bank?: BankRepo
  today?: string
}

/** Container: month state, data loading and writes. Form and list are presentational. */
export function TransactionsPage({ repo, catalog, accounts, rates, goals, debts, trips, recurring, transfers, bank, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(today.slice(0, 7))
  const ledger = useQuery({ queryKey: financeKeys.month(month), queryFn: () => repo.loadMonth(month) })
  const cat = useQuery({ queryKey: financeKeys.catalog, queryFn: () => catalog.load() })
  const acc = useQuery({ queryKey: financeKeys.accounts, queryFn: () => accounts.load() })
  const fx = useQuery({ queryKey: financeKeys.rates, queryFn: () => rates.load() })
  const gl = useQuery({ queryKey: financeKeys.goals, queryFn: () => goals.load() })
  const dbt = useQuery({ queryKey: financeKeys.debts, queryFn: () => debts.load() })
  const trp = useQuery({ queryKey: financeKeys.tripOptions, queryFn: () => trips.load() })
  const moves = useQuery({
    queryKey: financeKeys.transfers(month),
    queryFn: () => transfers?.loadMonth(month) ?? Promise.resolve(null),
    enabled: !!transfers,
  })
  const due = useQuery({
    queryKey: financeKeys.due(today),
    queryFn: () => recurring?.due(today) ?? Promise.resolve([]),
    enabled: !!recurring,
  })
  // A linked expense also moves a goal, a debt or a trip budget, so refresh those with the month.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] }),
      queryClient.invalidateQueries({ queryKey: financeKeys.goals }),
      queryClient.invalidateQueries({ queryKey: financeKeys.debts }),
      queryClient.invalidateQueries({ queryKey: ['trips'] }),
      queryClient.invalidateQueries({ queryKey: financeKeys.recurring }),
      queryClient.invalidateQueries({ queryKey: financeKeys.balances }),
    ])

  const heading = <MonthHeading title="Transactions" month={month} onChange={setMonth} />
  if (ledger.isError || cat.isError || acc.isError || fx.isError || gl.isError || dbt.isError || trp.isError) return <>{heading}<p role="alert">Could not load your transactions.</p></>
  if (!ledger.data || !cat.data || !acc.data || !fx.data || !gl.data || !dbt.data || !trp.data) return <>{heading}<p aria-busy="true">Loading transactions…</p></>

  const base = ledger.data.baseCurrency
  const debtTargets = dbt.data.debts.filter((d) => !d.archived_at).map((d) => ({ id: d.debt_id, name: d.name, currency: d.currency }))
  const goalTargets = gl.data.goals.filter((g) => !g.archived_at).map((g) => ({ id: g.goal_id, name: g.name, currency: g.currency }))
  const linkNames = new Map([
    ...dbt.data.debts.map((d) => [d.debt_id, d.name] as const),
    ...gl.data.goals.map((g) => [g.goal_id, g.name] as const),
  ])
  const tripNames = new Map(trp.data.map((t) => [t.id, t.name] as const))
  const options: FormOptions = {
    base, categories: cat.data.categories, accounts: acc.data.accounts, rates: fx.data.rates, debts: debtTargets, goals: goalTargets, trips: trp.data,
  }
  // An edit keeps the debt, goal or trip the row points to, even if it is archived
  // or no longer offered for new transactions.
  const allDebts = dbt.data.debts.map((d) => ({ id: d.debt_id, name: d.name, currency: d.currency }))
  const allGoals = gl.data.goals.map((g) => ({ id: g.goal_id, name: g.name, currency: g.currency }))
  const optionsFor = (t: Pick<Transaction, 'debt_id' | 'goal_id'> & { trip_id?: string | null }): FormOptions => ({
    ...options,
    debts: debtTargets.concat(allDebts.filter((d) => d.id === t.debt_id && !debtTargets.some((x) => x.id === d.id))),
    goals: goalTargets.concat(allGoals.filter((g) => g.id === t.goal_id && !goalTargets.some((x) => x.id === g.id))),
    trips: t.trip_id && !tripNames.has(t.trip_id) ? [...trp.data, { id: t.trip_id, name: 'Current trip' }] : trp.data,
  })
  const bookId = ledger.data.bookId
  const monthTransfers = moves.data
  return (
    <div className="flex flex-col gap-4">
      {heading}
      {ledger.data.summary && <SummaryCard summary={ledger.data.summary} base={base} />}
      {bank && (
        <BankCard
          repo={bank}
          categories={cat.data.categories}
          onChanged={refresh}
          renderForm={(m, close) => (
            <TransactionForm
              // Money back (a refund) is income. What the email did not say is left to fill in.
              draft={{
                kind: m.kind === 'income' || m.kind === 'refund' ? 'income' : 'expense', amount: m.amount ?? '', currency: m.currency ?? base,
                occurred_on: m.occurred_on ?? today, category_id: m.category_id ?? '', account_id: m.account_id, debt_id: null, goal_id: null, note: m.merchant,
              }}
              label={`Log ${m.merchant ?? m.subject ?? 'bank email'}`}
              today={today}
              options={options}
              onCancel={close}
              onSubmit={async (tx) => {
                await bank.log(bookId, m.id, tx)
                close()
                await refresh()
              }}
            />
          )}
        />
      )}
      {recurring && due.data && (
        <DueCard
          due={due.data}
          today={today}
          onSkip={async (d: DueDate) => {
            await recurring.skip(bookId, d.item.id, d.due_on)
            await refresh()
          }}
          onUndo={async (d: DueDate) => {
            await recurring.unskip(d.item.id, d.due_on)
            await refresh()
          }}
          renderRecorder={(d, close) => d.item.kind === 'transfer' ? (
            <TransferForm
              // A recurring transfer still records into accounts archived since.
              accounts={acc.data.accounts.filter((a) => !a.archived_at || a.id === d.item.account_id || a.id === d.item.to_account_id)}
              rates={fx.data.rates}
              base={base}
              today={today}
              draft={{ amount: d.item.amount, account_id: d.item.account_id, to_account_id: d.item.to_account_id ?? '', occurred_on: d.due_on }}
              label={`Record ${d.item.name}`}
              onCancel={close}
              onSubmit={async (t) => {
                await recurring.confirm(bookId, d.item.id, d.due_on, { kind: 'transfer', ...t })
                close()
                await refresh()
              }}
            />
          ) : (
            <TransactionForm
              draft={{ ...d.item, kind: d.item.kind, category_id: d.item.category_id ?? '', occurred_on: d.due_on }}
              label={`Record ${d.item.name}`}
              today={today}
              options={optionsFor(d.item)}
              onCancel={close}
              onSubmit={async (tx) => {
                await recurring.confirm(bookId, d.item.id, d.due_on, tx)
                close()
                await refresh()
              }}
            />
          )}
        />
      )}
      <Card>
        <CardContent className="pt-0">
          <TransactionForm
            today={today}
            options={options}
            onSubmit={async (tx) => {
              await repo.add(bookId, tx)
              // The form clears once the row is saved. Waiting for every screen to
              // reload first would let a late reset wipe the next entry being typed.
              void refresh()
            }}
          />
        </CardContent>
      </Card>
      {transfers && monthTransfers && (
        <TransfersCard
          accounts={acc.data.accounts}
          transfers={monthTransfers.transfers}
          rates={fx.data.rates}
          base={base}
          today={today}
          onAdd={async (t) => {
            await transfers.add(monthTransfers.bookId, t)
            await refresh()
          }}
          onDelete={async (id) => {
            await transfers.remove(id)
            await refresh()
          }}
        />
      )}
      <TransactionList
        transactions={ledger.data.transactions}
        categories={cat.data.categories}
        linkNames={linkNames}
        tripNames={tripNames}
        base={base}
        emptyText={`No transactions in ${monthLabel(month)}.`}
        onDelete={async (id) => {
          await repo.remove(id)
          await refresh()
        }}
        renderEditor={(t, close) => (
          <TransactionForm
            initial={t}
            today={today}
            options={optionsFor(t)}
            onCancel={close}
            onSubmit={async (tx) => {
              await repo.update(t.id, tx)
              await refresh()
              close()
            }}
          />
        )}
      />
    </div>
  )
}

function SummaryCard({ summary, base }: { summary: MonthSummary; base: string }) {
  const locale = navigator.language
  const items = [
    ['Income', summary.income],
    ['Spent', summary.spent_total],
    ['Planned', summary.planned_total],
    ['Unallocated', summary.unallocated],
  ] as const
  return (
    <Card>
      <CardHeader><CardTitle className="sr-only">Month summary</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {items.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="font-medium">{formatMoney(value, base, locale)}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
