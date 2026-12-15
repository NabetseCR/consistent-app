import { describe, expect, it } from 'vitest'
import { countdownText, dateRange, statusLabel, tripDays } from './trip-dates'

describe('trip dates', () => {
  it('lists every day of the trip, first to last', () => {
    expect(tripDays('2027-01-30', '2027-02-02')).toEqual(['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02'])
    expect(tripDays('2027-01-30', '2027-01-30')).toEqual(['2027-01-30'])
  })

  it('formats a date range compactly', () => {
    expect(dateRange('2027-01-14', '2027-01-23')).toBe('Jan 14 – 23, 2027')
    expect(dateRange('2027-01-30', '2027-02-02')).toBe('Jan 30 – Feb 2, 2027')
    expect(dateRange('2027-01-14', '2027-01-14')).toBe('Jan 14, 2027')
  })

  it('names each status', () => {
    expect(statusLabel('planning')).toBe('Planning')
    expect(statusLabel('upcoming')).toBe('Upcoming')
    expect(statusLabel('in_progress')).toBe('In progress')
    expect(statusLabel('past')).toBe('Past')
  })

  it('counts down to a confirmed trip', () => {
    expect(countdownText(1)).toBe('Tomorrow')
    expect(countdownText(30)).toBe('In 30 days')
    expect(countdownText(null)).toBeNull()
  })
})
