import { describe, expect, it } from 'vitest'
import { bucketTemplates, buildStarterPlan } from './starter-plan'

const spendingPct = (id: string) =>
  buildStarterPlan(id)
    .buckets.filter((b) => b.name !== 'Income')
    .reduce((sum, b) => sum + b.targetPct, 0)

describe('bucketTemplates', () => {
  it('offers 50/30/20, 60/20/20 and 80/20', () => {
    expect(bucketTemplates.map((t) => t.id)).toEqual(['50-30-20', '60-20-20', '80-20'])
  })

  it.each(['50-30-20', '60-20-20', '80-20'])('%s splits spending buckets to exactly 100%%', (id) => {
    expect(spendingPct(id)).toBe(100)
  })
})

describe('buildStarterPlan', () => {
  it('builds 50/30/20 as Needs, Wants, Savings plus an Income bucket', () => {
    const plan = buildStarterPlan('50-30-20')
    expect(plan.buckets.map((b) => [b.name, b.kind, b.targetPct])).toEqual([
      ['Needs', 'needs', 50],
      ['Wants', 'wants', 30],
      ['Savings', 'savings', 20],
      ['Income', 'other', 0],
    ])
  })

  it('puts the starter categories from the 2026 sheet under the right buckets', () => {
    const byBucket = Object.fromEntries(
      buildStarterPlan('50-30-20').buckets.map((b) => [b.name, b.categories.map((c) => c.name)]),
    )
    expect(byBucket).toEqual({
      Needs: ['Car', 'Food', 'Bills', 'Gas', 'Phone'],
      Wants: ['Gym'],
      Savings: ['Personal', 'Travel', 'Emergency', 'Shopping', 'Car registration (Marchamo)'],
      Income: ['Salary', 'Side income', 'Family support'],
    })
  })

  it('marks only Income categories as income', () => {
    for (const bucket of buildStarterPlan('60-20-20').buckets) {
      const expected = bucket.name === 'Income' ? 'income' : 'expense'
      expect(bucket.categories.every((c) => c.kind === expected)).toBe(true)
    }
  })

  it('80/20 merges needs and wants into one Spending bucket', () => {
    const plan = buildStarterPlan('80-20')
    expect(plan.buckets.map((b) => [b.name, b.targetPct])).toEqual([
      ['Spending', 80],
      ['Savings', 20],
      ['Income', 0],
    ])
    expect(plan.buckets[0]?.categories.map((c) => c.name)).toEqual(['Car', 'Food', 'Bills', 'Gas', 'Phone', 'Gym'])
  })

  it('numbers buckets and categories in display order', () => {
    const plan = buildStarterPlan('50-30-20')
    expect(plan.buckets.map((b) => b.sortOrder)).toEqual([0, 1, 2, 3])
    expect(plan.buckets[0]?.categories.map((c) => c.sortOrder)).toEqual([0, 1, 2, 3, 4])
  })

  it('creates every category name once (names are unique per book)', () => {
    const names = buildStarterPlan('50-30-20').buckets.flatMap((b) => b.categories.map((c) => c.name))
    expect(new Set(names).size).toBe(names.length)
  })

  it('rejects an unknown template', () => {
    expect(() => buildStarterPlan('nope')).toThrow()
  })
})
