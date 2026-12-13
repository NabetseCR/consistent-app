/**
 * First-run setup: a bucket template plus the owner's starter categories.
 * Client-side constants (decision in the catalog migration), not seeded in SQL.
 */
export type BucketKind = 'needs' | 'wants' | 'savings' | 'other'
export type CategoryKind = 'expense' | 'income'

type Group = 'needs' | 'wants' | 'savings' | 'income'

export type BucketTemplate = {
  id: string
  label: string
  description: string
  buckets: { name: string; kind: BucketKind; targetPct: number; groups: Group[] }[]
}

export type StarterPlan = {
  buckets: {
    name: string
    kind: BucketKind
    targetPct: number
    sortOrder: number
    categories: { name: string; kind: CategoryKind; sortOrder: number }[]
  }[]
}

/** The 2026 budget sheet's lines, in English. */
const starterCategories = new Map<Group, string[]>([
  ['needs', ['Car', 'Food', 'Bills', 'Gas', 'Phone']],
  ['wants', ['Gym']],
  ['savings', ['Personal', 'Travel', 'Emergency', 'Shopping', 'Car registration (Marchamo)']],
  ['income', ['Salary', 'Side income', 'Family support']],
])

// Income transactions need a category, and every category needs a bucket.
const income = { name: 'Income', kind: 'other', targetPct: 0, groups: ['income'] } as const

export const bucketTemplates: BucketTemplate[] = [
  {
    id: '50-30-20',
    label: '50/30/20',
    description: 'Half to needs, 30% to wants, 20% to savings. The classic starting point.',
    buckets: [
      { name: 'Needs', kind: 'needs', targetPct: 50, groups: ['needs'] },
      { name: 'Wants', kind: 'wants', targetPct: 30, groups: ['wants'] },
      { name: 'Savings', kind: 'savings', targetPct: 20, groups: ['savings'] },
      { ...income, groups: [...income.groups] },
    ],
  },
  {
    id: '60-20-20',
    label: '60/20/20',
    description: 'More room for needs when the cost of living is high.',
    buckets: [
      { name: 'Needs', kind: 'needs', targetPct: 60, groups: ['needs'] },
      { name: 'Wants', kind: 'wants', targetPct: 20, groups: ['wants'] },
      { name: 'Savings', kind: 'savings', targetPct: 20, groups: ['savings'] },
      { ...income, groups: [...income.groups] },
    ],
  },
  {
    id: '80-20',
    label: '80/20',
    description: 'Pay yourself first: save 20%, spend the rest freely.',
    buckets: [
      { name: 'Spending', kind: 'other', targetPct: 80, groups: ['needs', 'wants'] },
      { name: 'Savings', kind: 'savings', targetPct: 20, groups: ['savings'] },
      { ...income, groups: [...income.groups] },
    ],
  },
]

export function buildStarterPlan(templateId: string): StarterPlan {
  const template = bucketTemplates.find((t) => t.id === templateId)
  if (!template) throw new Error(`Unknown bucket template: ${templateId}`)

  return {
    buckets: template.buckets.map((bucket, i) => ({
      name: bucket.name,
      kind: bucket.kind,
      targetPct: bucket.targetPct,
      sortOrder: i,
      categories: bucket.groups
        .flatMap((g) => (starterCategories.get(g) ?? []).map((name) => ({ name, group: g })))
        .map(({ name, group }, j) => ({
          name,
          kind: group === 'income' ? ('income' as const) : ('expense' as const),
          sortOrder: j,
        })),
    })),
  }
}
