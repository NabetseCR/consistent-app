import { describe, expect, it } from 'vitest'
import { buildPrompt, parseReply, type PromptData, type Review } from './review'

const review: Review = {
  status: 'watch', headline: 'Spending is above plan', summary: 'You kept less than usual.', wins: ['Debt is falling'],
  concerns: ['Food is over budget'], actions: [{ title: 'Cap Food at 300', why: 'It is 50 over.' }],
}
const reply = JSON.stringify(review)

describe('parseReply', () => {
  it('reads the reply', () => {
    expect(parseReply(reply)).toEqual({ ok: true, review })
  })
  it('reads it inside a code block with text around it', () => {
    expect(parseReply(`Here is your review:\n\`\`\`json\n${reply}\n\`\`\`\nGood luck!`)).toEqual({ ok: true, review })
  })
  it('reads it after a phone turned its quotes into curly ones', () => {
    expect(parseReply(reply.replace(/"/g, '”'))).toEqual({ ok: true, review })
  })
  it('keeps curly quotes that are part of the text', () => {
    const r = { ...review, headline: 'The “fun” budget' }
    expect(parseReply(JSON.stringify(r))).toEqual({ ok: true, review: r })
  })
  it('drops anything extra instead of storing it', () => {
    expect(parseReply(JSON.stringify({ ...review, html: '<script>' }))).toEqual({ ok: true, review })
  })
  it.each([
    ['nothing', ''],
    ['plain text', 'Your finances look fine.'],
    ['half a reply', reply.slice(0, -20)],
    ['another status', JSON.stringify({ ...review, status: 'great' })],
    ['no actions', JSON.stringify({ ...review, actions: [] })],
    ['a missing part', JSON.stringify({ status: 'good' })],
    ['a text without end', JSON.stringify({ ...review, summary: 'x'.repeat(5000) })],
  ])('refuses %s', (_, text) => {
    expect(parseReply(text)).toEqual({ ok: false })
  })
})

const data: PromptData = {
  today: '2026-12-31',
  health: {
    base_currency: 'USD', balances_total: '1800.00', debts_total: '2900.00', net_worth: '-1100.00', unconverted: 0, income_month: '2000.00',
    kept_month: '500.00', savings_rate_month: '25.00', debt_paid_month: '300.00', debt_pct_month: '15.00', income_6m: '12000.00', kept_6m: '4200.00',
    savings_rate_6m: null, debt_paid_6m: '1800.00', debt_pct_6m: '15.00', liquid: '2000.00', monthly_spending: '1300.00', emergency_months: '1.5',
  },
  distribution: {
    baseCurrency: 'USD',
    buckets: [{ bucket_id: 'b1', name: 'Needs', kind: 'needs', target_pct: '50.00', spent: '3300.00', spent_pct: '55.0', income: '6000.00' }],
    top: [{ category_id: 'c1', name: 'Rent', bucket: 'Needs', spent: '2400.00', share_pct: '66.7', total_spent: '3600.00', rank: 1 }],
  },
  projection: [{ month: '2027-01-01', income: '2000.00', outflow: '3040.00', net: '-1040.00', balance: '-40.00', start_balance: '1000.00', unconverted: 0 }],
  budget: [{ name: 'Food', planned: '300.00', spent: '350.00', remaining: '-50.00' }],
  previous: null,
}

describe('buildPrompt', () => {
  it('carries the numbers as the app computed them', () => {
    const prompt = buildPrompt(data)
    for (const part of [
      'Today: 2026-12-31', 'Net worth: -1100.00', 'Savings rate, last 6 months: no data', 'Emergency fund: 1.5 months',
      'Needs: 55.0% of income (target 50.00%)', 'Rent: 2400.00 (66.7% of spending)', 'Food: planned 300.00, spent 350.00, left -50.00', '2027-01: in 2000.00, out 3040.00, balance -40.00',
    ]) expect(prompt).toContain(part)
  })
  it('asks for a reply the app can read, but is not one itself when pasted by mistake', () => {
    const prompt = buildPrompt(data)
    expect(prompt).toContain('Reply with only this JSON')
    expect(parseReply(prompt)).toEqual({ ok: false })
    expect(parseReply(prompt.replace(/"headline": ".*"/, '"headline": "Mine"')).ok).toBe(true)
  })
  it('brings back the last review, to check what was done', () => {
    expect(buildPrompt({ ...data, previous: { created_at: '2026-12-01T10:00:00Z', review } })).toContain('Last review (2026-12-01): Spending is above plan\n- Cap Food at 300')
  })
  it('leaves out what has no data', () => {
    const prompt = buildPrompt({ ...data, budget: [], projection: [] })
    expect(prompt).not.toContain('Budget this month')
    expect(prompt).not.toContain('Balance ahead')
  })
})
