import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { BucketShare, BudgetRepo, BudgetRow, ExpectedIncome, TemplateLine, TemplatePlan } from '../data/budget-repo'
import type { CatalogRepo } from '../data/catalog-repo'
import type { MonthSummary } from '../data/transactions-repo'
import { shiftMonth } from '@/lib/month'
import { BudgetPage } from './BudgetPage'

const unused = async () => {
  throw new Error('not used here')
}
const cents = (a: string) => BigInt(a.includes('.') ? a.replace('.', '') : `${a}00`)
const money = (c: bigint) => {
  const s = (c < 0n ? -c : c).toString().padStart(3, '0')
  return `${c < 0n ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`
}

const CATEGORIES = [
  { id: 'food', bucket_id: 'needs', name: 'Food', kind: 'expense', archived_at: null, sort_order: 0 },
  { id: 'gas', bucket_id: 'needs', name: 'Gas', kind: 'expense', archived_at: null, sort_order: 1 },
  { id: 'gym', bucket_id: 'wants', name: 'Gym', kind: 'expense', archived_at: null, sort_order: 0 },
  { id: 'old', bucket_id: 'wants', name: 'Old', kind: 'expense', archived_at: '2026-01-01', sort_order: 1 },
  { id: 'trip', bucket_id: 'savings', name: 'Trip', kind: 'expense', archived_at: null, sort_order: 0 },
  { id: 'salary', bucket_id: 'needs', name: 'Salary', kind: 'income', archived_at: null, sort_order: 9 },
].map((c) => ({ ...c, kind: c.kind as 'income' | 'expense' }))
const thousand = { recorded: '0', upcoming: '1000.00', expected: '1000.00', unconverted: 0 }

/** Mirrors budget_vs_actual, including its shape: a missing side is coalesce(x, 0), so '0', not '0.00'. */
function fakes(
  spent: Record<string, Record<string, string>> = {},
  plans: Record<string, Record<string, string>> = {},
  shares: BucketShare[] = [],
  /** What expected_income returns, the template and recurring expenses per category, and what plan_from_template would write. */
  opts: {
    expected?: ExpectedIncome
    filled?: Record<string, string>
    template?: Record<string, TemplatePlan>
    recurring?: Record<string, string>
    unconverted?: Record<string, number>
    summary?: MonthSummary
  } = {},
) {
  const expected = opts.expected ?? { recorded: '0', upcoming: '0', expected: '0', unconverted: 0 }
  const filled: string[] = []
  const template: Record<string, TemplatePlan | null> = { ...opts.template }
  const templateUpdates: [string, TemplatePlan | null][] = []
  // Mirrors template_lines: one row per active expense category, totals on every row.
  const templateLines = (): TemplateLine[] => {
    const income = Number(expected.expected)
    const lines = CATEGORIES.filter((c) => c.kind === 'expense' && !c.archived_at).map((c) => {
      const plan = template[c.id] ?? null
      const recurring = opts.recurring?.[c.id] ?? '0.00'
      const amount = !plan ? null
        : plan.way === 'share' ? (income * Number(plan.pct) / 100).toFixed(2)
        : plan.way === 'fixed' ? plan.amount : recurring
      const pct = !plan ? null : plan.way === 'share' ? plan.pct : income > 0 ? (Number(amount) * 100 / income).toFixed(2) : null
      return { category_id: c.id, way: plan?.way ?? null, amount, pct, recurring, unconverted: opts.unconverted?.[c.id] ?? 0 }
    })
    const total = lines.reduce((sum, l) => sum + Number(l.amount ?? 0), 0)
    return lines.map((l) => ({ ...l, total: total.toFixed(2), total_pct: income > 0 ? (total * 100 / income).toFixed(2) : null }))
  }
  const budget: BudgetRepo = {
    loadMonth: async (month) => {
      const plan = plans[month]
      const ids = new Set([...Object.keys(plan ?? {}), ...Object.keys(spent[month] ?? {})])
      const rows: BudgetRow[] = [...ids].map((id) => {
        const p = plan?.[id] ?? '0'
        const s = spent[month]?.[id] ?? '0'
        return { category_id: id, planned: p, spent: s, remaining: money(cents(p) - cents(s)) }
      })
      const previous = plans[shiftMonth(month, -1)]
      return {
        bookId: 'book-1', baseCurrency: 'USD', budgetId: plan ? `b-${month}` : null, rows, summary: opts.summary ?? null, shares, expected,
        template: templateLines(),
        previousHasPlan: !!previous && Object.keys(previous).length > 0,
      }
    },
    startPlan: async (_book, month, copy) => {
      plans[month] = copy ? { ...plans[shiftMonth(month, -1)] } : {}
    },
    fillFromTemplate: async (_book, month) => {
      filled.push(month)
      plans[month] = { ...plans[month], ...opts.filled }
    },
    setPlanned: async (_book, budgetId, category, planned) => {
      const month = budgetId.slice(2)
      plans[month] = { ...plans[month], [category]: planned }
    },
    setTemplate: async (category, plan) => {
      templateUpdates.push([category, plan])
      template[category] = plan
    },
  }
  const catalog: CatalogRepo = {
    load: async () => ({
      bookId: 'book-1',
      buckets: [
        { id: 'needs', name: 'Needs', kind: 'needs', target_pct: 50, sort_order: 0 },
        { id: 'wants', name: 'Wants', kind: 'wants', target_pct: 30, sort_order: 1 },
        { id: 'savings', name: 'Savings', kind: 'savings', target_pct: 20, sort_order: 2 },
      ],
      categories: CATEGORIES,
    }),
    applyStarterPlan: unused, addCategory: unused, updateBucket: unused, updateCategory: unused,
  }
  return { plans, filled, templateUpdates, repos: { repo: budget, catalog } }
}

function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BudgetPage {...f.repos} today="2026-12-13" />
    </QueryClientProvider>,
  )
  return f
}

describe('BudgetPage', () => {
  it("copies last month's plan into a month that has none", async () => {
    const { plans } = renderPage(fakes({}, { '2026-11': { food: '300.00', gym: '45.00' } }))
    expect(await screen.findByText('No plan for December 2026 yet.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: "Copy November 2026's plan" }))
    expect(await screen.findByLabelText('Planned for Food')).toHaveValue('300.00')
    expect(plans['2026-12']).toEqual({ food: '300.00', gym: '45.00' })
  })

  it('starts an empty plan listing active expense categories by bucket', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Start an empty plan' }))
    const needs = await screen.findByRole('group', { name: 'Needs' })
    expect(within(needs).getAllByRole('textbox').map((i) => i.getAttribute('aria-label'))).toEqual(['Planned for Food', 'Planned for Gas'])
    expect(within(screen.getByRole('group', { name: 'Wants' })).getAllByRole('textbox')).toHaveLength(1)
    expect(screen.queryByLabelText('Planned for Salary')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Planned for Old')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start from template' })).not.toBeInTheDocument()
  })

  it('shows the income expected this month: recorded so far and still to come', async () => {
    renderPage(fakes({}, {}, [], { expected: { recorded: '1000.00', upcoming: '1300.00', expected: '2300.00', unconverted: 0 } }))
    expect(await screen.findByText('Expected income $2,300.00 · $1,000.00 recorded, $1,300.00 still to come')).toBeInTheDocument()
    expect(screen.queryByText(/no exchange rate/)).not.toBeInTheDocument()
  })

  it('measures the plan against expected income, not only what is recorded', async () => {
    const expected = { recorded: '0', upcoming: '2300.00', expected: '2300.00', unconverted: 0 }
    const summary = { income: '0', planned_total: '230.00', spent_total: '0', unallocated: '-230.00' }
    renderPage(fakes({}, { '2026-12': { food: '230.00' } }, [], { expected, summary }))
    expect(await screen.findByText('Planned $230.00 of $2,300.00 expected income · 10% assigned')).toBeInTheDocument()
  })

  it('says when the plan is more than expected income', async () => {
    const expected = { recorded: '0', upcoming: '2300.00', expected: '2300.00', unconverted: 0 }
    const summary = { income: '0', planned_total: '2500.00', spent_total: '0', unallocated: '-2500.00' }
    renderPage(fakes({}, { '2026-12': { food: '2500.00' } }, [], { expected, summary }))
    expect(await screen.findByText('Planned $2,500.00 of $2,300.00 expected income · more than expected')).toBeInTheDocument()
  })

  it('warns when recurring income has no exchange rate to count it', async () => {
    renderPage(fakes({}, {}, [], { expected: { recorded: '0', upcoming: '300.00', expected: '300.00', unconverted: 2 } }))
    expect(await screen.findByText('2 recurring income dates have no exchange rate yet, so they are not counted.')).toBeInTheDocument()
  })

  it('starts the month from the template', async () => {
    const { plans, filled } = renderPage(fakes({}, {}, [], {
      expected: { recorded: '0', upcoming: '2300.00', expected: '2300.00', unconverted: 0 },
      template: { food: { way: 'share', pct: '10.00' } },
      filled: { food: '230.00' },
    }))
    await userEvent.click(await screen.findByRole('button', { name: 'Start from template' }))
    expect(await screen.findByLabelText('Planned for Food')).toHaveValue('230.00')
    expect(filled).toEqual(['2026-12'])
    expect(plans['2026-12']).toEqual({ food: '230.00' })
  })

  it('fills an existing plan from the template only after confirming', async () => {
    const { filled } = renderPage(fakes({}, { '2026-12': { food: '100.00', gym: '45.00' } }, [], {
      expected: { recorded: '0', upcoming: '2300.00', expected: '2300.00', unconverted: 0 },
      template: { food: { way: 'share', pct: '10.00' } },
      filled: { food: '230.00' },
    }))
    await userEvent.click(await screen.findByRole('button', { name: 'Fill from template' }))
    expect(screen.getByText('Template categories get their amount: fixed, a share of expected income, or their recurring expenses. Others stay.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(filled).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Fill from template' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm fill' }))
    expect(await screen.findByDisplayValue('230.00')).toBeInTheDocument()
    expect(screen.getByLabelText('Planned for Gym')).toHaveValue('45.00')
    expect(filled).toEqual(['2026-12'])
  })

  it('saves a planned amount and shows spending against it', async () => {
    const { plans } = renderPage(fakes({ '2026-12': { food: '120.00' } }, { '2026-12': {} }))
    const input = await screen.findByLabelText('Planned for Food')
    await userEvent.type(input, '300')
    await userEvent.tab()
    expect(await screen.findByText('$180.00 left')).toBeInTheDocument()
    expect(plans['2026-12']).toEqual({ food: '300.00' })
    expect(screen.getByRole('meter', { name: 'Food' })).toHaveAttribute('aria-valuetext', '$120.00 of $300.00')
  })

  it('rejects an invalid planned amount without saving', async () => {
    const { plans } = renderPage(fakes({}, { '2026-12': {} }))
    await userEvent.type(await screen.findByLabelText('Planned for Food'), '12.345')
    await userEvent.tab()
    expect(await screen.findByRole('alert')).toHaveTextContent('Food: Use at most 2 decimals.')
    expect(plans['2026-12']).toEqual({})
  })

  it('keeps categories with no plan and no spending quiet', async () => {
    renderPage(fakes({}, { '2026-12': { gas: '20.00' } }))
    await screen.findByLabelText('Planned for Gas')
    expect(screen.getAllByRole('meter').map((m) => m.getAttribute('aria-label'))).toEqual(['Gas'])
    expect(screen.queryByText(/\$0\.00 left/)).not.toBeInTheDocument()
    expect(screen.getByText('No spending logged this month.')).toBeInTheDocument()
  })

  it("shows each bucket's share of income next to its target", async () => {
    renderPage(fakes({}, { '2026-12': {} }, [
      { bucket_id: 'needs', target_pct: '50.00', planned_pct: '63.0', spent_pct: '15.0' },
      { bucket_id: 'wants', target_pct: '30.00', planned_pct: '0.0', spent_pct: '0.5' },
      { bucket_id: 'savings', target_pct: '20.00', planned_pct: '25.0', spent_pct: '0.0' },
    ]))
    const needs = await screen.findByRole('group', { name: 'Needs' })
    expect(needs).toHaveTextContent('Planned 63% · spent 15% of expected income · target 50%')
    expect(within(needs).getByText('Above target')).toBeInTheDocument()
    const wants = screen.getByRole('group', { name: 'Wants' })
    expect(wants).toHaveTextContent('Planned 0% · spent 0.5% of expected income · target 30%')
    expect(within(wants).queryByText('Above target')).not.toBeInTheDocument()
    // Saving more than the target is good news, not a warning.
    expect(within(screen.getByRole('group', { name: 'Savings' })).queryByText('Above target')).not.toBeInTheDocument()
  })

  it('shows only the target until income is expected', async () => {
    renderPage(fakes({}, { '2026-12': {} }, [{ bucket_id: 'needs', target_pct: '50.00', planned_pct: null, spent_pct: null }]))
    expect(await screen.findByRole('group', { name: 'Needs' })).toHaveTextContent('Target 50% · add recurring income or log income to see shares')
  })

  it('flags overspending with words, not only color', async () => {
    renderPage(fakes({ '2026-12': { food: '350.00' } }, { '2026-12': { food: '300.00' } }))
    expect(await screen.findByText('Over by $50.00')).toBeInTheDocument()
  })

  it('ranks where the money went, unplanned and archived categories included', async () => {
    renderPage(fakes({ '2026-12': { food: '120.00', gas: '40.00', old: '300.50' } }, { '2026-12': { food: '300.00', gym: '45.00' } }))
    const list = await screen.findByRole('list', { name: 'Spending by category' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Old$300.50', 'Food$120.00', 'Gas$40.00'])
  })

  it("shows each template category's amount next to its share of expected income", async () => {
    renderPage(fakes({}, {}, [], {
      expected: thousand,
      template: { food: { way: 'share', pct: '10.00' }, gas: { way: 'fixed', amount: '400.00' }, gym: { way: 'recurring' } },
      recurring: { gym: '500.00', trip: '20.00' },
    }))
    const card = await screen.findByRole('region', { name: 'Template' })
    expect(within(card).getByLabelText('Share for Food')).toHaveValue('10')
    expect(within(card).getByLabelText('Amount for Gas')).toHaveValue('400.00')
    expect(within(card).getByLabelText('How to plan Gym')).toHaveValue('recurring')
    expect(within(card).getByText('$100.00 · 10% of income')).toBeInTheDocument()
    expect(within(card).getByText('$400.00 · 40% of income')).toBeInTheDocument()
    expect(within(card).getByText('$500.00 · 50% of income, from recurring expenses')).toBeInTheDocument()
    expect(within(card).getByLabelText('How to plan Trip')).toHaveValue('')
    expect(within(card).getByRole('option', { name: 'Recurring expenses ($20.00)' })).toBeInTheDocument()
    expect(within(card).queryByLabelText('How to plan Old')).not.toBeInTheDocument()
    expect(within(card).queryByLabelText('How to plan Salary')).not.toBeInTheDocument()
    expect(within(card).getByText('Template total $1,000.00 · 100% of expected income')).toBeInTheDocument()
  })

  it('plans a fixed cost as an amount and shows its share of income', async () => {
    const { templateUpdates } = renderPage(fakes({}, {}, [], { expected: thousand }))
    const card = await screen.findByRole('region', { name: 'Template' })
    await userEvent.selectOptions(within(card).getByLabelText('How to plan Gas'), 'Fixed amount')
    await userEvent.type(within(card).getByLabelText('Amount for Gas'), '500')
    await userEvent.tab()
    expect(await within(card).findByText('$500.00 · 50% of income')).toBeInTheDocument()
    expect(templateUpdates).toEqual([['gas', { way: 'fixed', amount: '500.00' }]])
  })

  it("follows a category's recurring expenses", async () => {
    const { templateUpdates } = renderPage(fakes({}, {}, [], { expected: thousand, recurring: { gym: '500.00' }, unconverted: { gym: 1 } }))
    const card = await screen.findByRole('region', { name: 'Template' })
    await userEvent.selectOptions(within(card).getByLabelText('How to plan Gym'), 'Recurring expenses ($500.00)')
    expect(await within(card).findByText('$500.00 · 50% of income, from recurring expenses')).toBeInTheDocument()
    expect(within(card).getByText('1 recurring date has no exchange rate yet, so it is not counted.')).toBeInTheDocument()
    expect(templateUpdates).toEqual([['gym', { way: 'recurring' }]])
  })

  it('keeps the amount when switching how a category is planned, and can leave it out', async () => {
    const { templateUpdates } = renderPage(fakes({}, {}, [], { expected: thousand, template: { gas: { way: 'fixed', amount: '400.00' } } }))
    const card = await screen.findByRole('region', { name: 'Template' })
    await userEvent.selectOptions(within(card).getByLabelText('How to plan Gas'), '% of income')
    expect(await within(card).findByLabelText('Share for Gas')).toHaveValue('40')
    await userEvent.selectOptions(within(card).getByLabelText('How to plan Gas'), 'Not planned')
    expect(await within(card).findByText('Template total $0.00 · 0% of expected income')).toBeInTheDocument()
    expect(templateUpdates).toEqual([['gas', { way: 'share', pct: '40.00' }], ['gas', null]])
  })

  it('rejects a share outside 0 to 100 or a bad amount without saving', async () => {
    const { templateUpdates } = renderPage(fakes({}, {}, [], { expected: thousand }))
    const card = await screen.findByRole('region', { name: 'Template' })
    await userEvent.selectOptions(within(card).getByLabelText('How to plan Gas'), '% of income')
    await userEvent.type(within(card).getByLabelText('Share for Gas'), '120')
    await userEvent.tab()
    expect(await within(card).findByRole('alert')).toHaveTextContent('Gas: Enter a share from 0 to 100, with at most 2 decimals.')
    await userEvent.selectOptions(within(card).getByLabelText('How to plan Food'), 'Fixed amount')
    await userEvent.type(within(card).getByLabelText('Amount for Food'), '12.345')
    await userEvent.tab()
    expect(await within(card).findByRole('alert')).toHaveTextContent('Food: Use at most 2 decimals.')
    expect(templateUpdates).toEqual([])
  })

  it('warns when the template plans more than all of expected income', async () => {
    renderPage(fakes({}, {}, [], {
      expected: thousand,
      template: { food: { way: 'fixed', amount: '600.00' }, gym: { way: 'fixed', amount: '450.00' } },
    }))
    const card = await screen.findByRole('region', { name: 'Template' })
    expect(await within(card).findByText('Template total $1,050.00 · 105% of expected income')).toBeInTheDocument()
    expect(within(card).getByText('More than all of your expected income.')).toBeInTheDocument()
  })

  it('shows amounts alone until income is expected', async () => {
    renderPage(fakes({}, {}, [], { template: { gas: { way: 'fixed', amount: '400.00' } } }))
    const card = await screen.findByRole('region', { name: 'Template' })
    expect(within(card).getByText('$400.00')).toBeInTheDocument()
    expect(within(card).getByText('Template total $400.00')).toBeInTheDocument()
  })

  it('moves between months', async () => {
    renderPage(fakes({}, { '2026-12': {} }))
    await screen.findByLabelText('Planned for Food')
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(await screen.findByText('No plan for November 2026 yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument()
  })
})
