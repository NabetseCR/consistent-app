import type { ParseError } from './domain/money'

/** User-facing copy for parseAmount failures. */
export const amountErrors: Record<ParseError, string> = {
  empty: 'Enter an amount.',
  invalid: 'Enter an amount like 1,234.56.',
  negative: 'Amounts are positive. Pick Income or Expense instead.',
  too_many_decimals: 'Use at most 2 decimals.',
  too_large: 'That amount is too large.',
}
