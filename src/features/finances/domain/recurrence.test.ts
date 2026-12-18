import { describe, expect, it } from 'vitest'
import { describeRule } from './recurrence'

describe('describeRule (how a recurring item repeats, in words)', () => {
  it.each([
    [{ freq: 'semimonthly', every: 1, starts_on: '2026-12-01' }, '15th and last day of each month'],
    [{ freq: 'months', every: 1, starts_on: '2026-12-01' }, 'Monthly on the 1st'],
    [{ freq: 'months', every: 1, starts_on: '2026-12-22' }, 'Monthly on the 22nd'],
    [{ freq: 'months', every: 1, starts_on: '2026-12-13' }, 'Monthly on the 13th'],
    [{ freq: 'months', every: 1, starts_on: '2026-12-31' }, 'Monthly on the 31st (or the last day)'],
    [{ freq: 'months', every: 1, starts_on: '2026-12-29' }, 'Monthly on the 29th (or the last day)'],
    [{ freq: 'months', every: 3, starts_on: '2026-01-15' }, 'Every 3 months on the 15th'],
    [{ freq: 'years', every: 1, starts_on: '2026-03-15' }, 'Yearly on Mar 15'],
    [{ freq: 'years', every: 2, starts_on: '2024-02-29' }, 'Every 2 years on Feb 29 (or Feb 28)'],
    [{ freq: 'weeks', every: 1, starts_on: '2026-12-04' }, 'Weekly on Fridays'],
    [{ freq: 'weeks', every: 2, starts_on: '2026-12-04' }, 'Every 2 weeks on Fridays'],
    [{ freq: 'days', every: 1, starts_on: '2026-12-04' }, 'Daily'],
    [{ freq: 'days', every: 10, starts_on: '2026-12-04' }, 'Every 10 days'],
  ] as const)('%o reads "%s"', (rule, text) => {
    expect(describeRule({ ...rule, ends_on: null })).toBe(text)
  })

  it('adds the end date when there is one', () => {
    expect(describeRule({ freq: 'months', every: 1, starts_on: '2026-01-10', ends_on: '2027-03-10' })).toBe(
      'Monthly on the 10th, until Mar 10, 2027',
    )
  })

  it('never shifts the weekday with the device time zone', () => {
    // A plain date, read as UTC midnight, is a Friday everywhere.
    expect(describeRule({ freq: 'weeks', every: 1, starts_on: '2027-01-01', ends_on: null })).toBe('Weekly on Fridays')
  })
})
