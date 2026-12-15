import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { FxRate, RatesRepo } from '../data/rates-repo'
import { financeKeys } from '../data/query-keys'
import { allCurrencyCodes, isCurrencyCode } from '../domain/currencies'
import { invertRate } from '../domain/money'

const ratesKey = financeKeys.rates
const quoteFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

/** "1 USD ≈ 520.02 CRC": the stored rate inverted back, formatted from the exact string. */
const quoteOf = (r: FxRate) => quoteFormat.format(invertRate(r.rate_to_base) as Intl.StringNumericLiteral)

export function RatesSection({ repo }: { repo: RatesRepo }) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ratesKey, queryFn: () => repo.load() })

  return (
    <Card role="region" aria-labelledby="rates-heading">
      <CardHeader>
        <h3 id="rates-heading" className="font-semibold">Exchange rates</h3>
        <CardDescription>
          Rates prefill new transactions. Each transaction keeps its own rate, so changing these never changes past months.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {query.isPending && <p aria-busy="true">Loading rates…</p>}
        {query.isError && <p role="alert">Could not load your exchange rates.</p>}
        {query.data && (
          <>
            <ul className="flex flex-col divide-y">
              {query.data.rates.map((r) => (
                <li key={r.id} className="flex flex-wrap gap-2 py-1.5 text-sm">
                  <span>1 {query.data.baseCurrency} ≈ {quoteOf(r)} {r.currency}</span>
                  <span className="text-muted-foreground">from {r.valid_from}</span>
                </li>
              ))}
            </ul>
            <AddRateForm
              base={query.data.baseCurrency}
              onAdd={async (input) => {
                await repo.add(query.data.bookId, input)
                await queryClient.invalidateQueries({ queryKey: ratesKey })
              }}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

const today = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD in local time

const rateSchema = (base: string) =>
  z.object({
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine(isCurrencyCode, 'Enter a currency code, like JPY or EUR.')
      .refine((c) => c !== base, `${base} is your home currency. Pick another one.`),
    quote: z.string().trim().transform((quote, ctx) => {
      try {
        return invertRate(quote)
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Enter a rate greater than 0, like 520 or 58.5.' })
        return z.NEVER
      }
    }),
    valid_from: z.iso.date('Pick a date.'),
  })

function AddRateForm({ base, onAdd }: { base: string; onAdd: (input: Omit<FxRate, 'id'>) => Promise<void> }) {
  const schema = useMemo(() => rateSchema(base), [base])
  const suggestions = useMemo(() => allCurrencyCodes.filter((c) => c !== base), [base])
  const defaultValues: z.input<typeof schema> = { currency: '', quote: '', valid_from: today() }
  const form = useForm({ resolver: zodResolver(schema), defaultValues })
  const { errors, isSubmitting } = form.formState
  const error = errors.currency?.message ?? errors.quote?.message ?? errors.valid_from?.message ?? errors.root?.message
  const submit = form.handleSubmit(async ({ currency, quote, valid_from }) => {
    try {
      await onAdd({ currency, rate_to_base: quote, valid_from })
      form.reset({ ...defaultValues, currency })
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2" noValidate>
      <span className="text-sm">1 {base} =</span>
      <Input aria-label="Rate" inputMode="decimal" placeholder="520" className="h-8 w-24" {...form.register('quote')} />
      {/* Any ISO code: typing filters the suggestions; the schema rejects codes that don't exist. */}
      <Input
        aria-label="Rate currency"
        list="rate-currencies"
        placeholder="CRC"
        autoCapitalize="characters"
        autoComplete="off"
        maxLength={3}
        className="h-8 w-20 uppercase"
        {...form.register('currency')}
      />
      <datalist id="rate-currencies">
        {suggestions.map((c) => <option key={c} value={c} />)}
      </datalist>
      <Input aria-label="Valid from" type="date" className="h-8 w-40" {...form.register('valid_from')} />
      <Button type="submit" size="sm" disabled={isSubmitting}>Add rate</Button>
      {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
    </form>
  )
}
