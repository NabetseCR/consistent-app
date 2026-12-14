import type { NewHabit } from '../data/habits-repo'

/** Chosen by the owner (2026-12-14): offered with one tap, never created on their own. */
export const starterHabits: readonly NewHabit[] = [
  { name: 'Water', kind: 'count', goal: 8 },
  { name: 'Exercise', kind: 'check', goal: 1 },
  { name: 'Read scriptures', kind: 'check', goal: 1 },
]
