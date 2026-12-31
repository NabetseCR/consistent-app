import { z } from 'zod'
import type { Distribution, FinanceHealth, ProjectionMonth } from '../data/insights-repo'

/**
 * The smart analysis: the owner copies a prompt with the app's own numbers
 * into a Claude chat, and pastes the reply back. The prompt fixes the shape of
 * the reply, and this file is the only place that knows it.
 */
const line = z.string().trim().min(1).max(300)
const schema = z.object({
  status: z.enum(['good', 'watch', 'attention']),
  headline: line,
  summary: z.string().trim().min(1).max(1500),
  wins: z.array(line).max(5),
  concerns: z.array(line).max(5),
  actions: z.array(z.object({ title: line, why: z.string().trim().max(500) })).min(1).max(5),
})
export type Review = z.infer<typeof schema>

/** What the prompt shows as the shape to follow. */
const example: Review = {
  status: 'good',
  headline: 'One short sentence with the main point',
  summary: 'Two to four short sentences explaining what the numbers say.',
  wins: ['Something that is going well, with its number'],
  concerns: ['Something to watch, with its number'],
  actions: [{ title: 'One concrete thing to do this month', why: 'Why it matters, with a number' }],
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Accepts the JSON alone, in a code block, with text around it, or with curly quotes. */
export function parseReply(text: string): { ok: true; review: Review } | { ok: false } {
  const body = text.slice(Math.max(text.indexOf('{'), 0), text.lastIndexOf('}') + 1)
  const parsed = schema.safeParse(jsonOf(body) ?? jsonOf(body.replace(/[“”]/g, '"')))
  // The prompt itself, pasted back by mistake, still carries the example.
  return parsed.success && parsed.data.headline !== example.headline ? { ok: true, review: parsed.data } : { ok: false }
}

export type PromptData = {
  today: string
  health: FinanceHealth
  distribution: Distribution | null
  projection: ProjectionMonth[]
  budget: { name: string; planned: string; spent: string; remaining: string }[]
  previous: { created_at: string; review: Review } | null
}

const section = (title: string, lines: string[]) => (lines.length > 0 ? `\n## ${title}\n${lines.map((l) => `- ${l}`).join('\n')}\n` : '')
const pct = (value: string | null) => (value === null ? 'no data' : `${value}%`)

/** Every number is as SQL computed it: Claude explains them, it does not add them up. */
export function buildPrompt({ today, health: h, distribution, projection, budget, previous }: PromptData) {
  return `You are reviewing my personal finances. Use only the numbers below; they are already calculated, so do not recalculate or invent any. If something has no data, say so instead of guessing. Be direct, kind and practical, in plain words.

Today: ${today}. All amounts are in ${h.base_currency}. "Last 6 months" means the last six complete months; this month is not over yet.
${section('Health', [
  `Net worth: ${h.net_worth} (accounts ${h.balances_total}, debts ${h.debts_total})`,
  ...(h.unconverted > 0 ? [`${h.unconverted} accounts or debts have no exchange rate and are missing from net worth`] : []),
  `Income this month: ${h.income_month}; kept ${h.kept_month}`,
  `Savings rate, this month: ${pct(h.savings_rate_month)} (guide: 20% or more)`,
  `Savings rate, last 6 months: ${pct(h.savings_rate_6m)}`,
  `Debt payments, this month: ${pct(h.debt_pct_month)} of income (guide: under 36%)`,
  `Debt payments, last 6 months: ${pct(h.debt_pct_6m)} of income`,
  `Emergency fund: ${h.emergency_months === null ? 'no data' : `${h.emergency_months} months`} (guide: 3 to 6; ${h.liquid} available, spending ${h.monthly_spending} a month)`,
])}${section('Spending by bucket, last 6 months', (distribution?.buckets ?? []).map((b) => `${b.name}: ${pct(b.spent_pct)} of income (target ${b.target_pct}%)`))}${section(
    'Top categories, last 6 months', (distribution?.top ?? []).map((t) => `${t.name}: ${t.spent} (${t.share_pct}% of spending)`))}${section(
    'Budget this month', budget.map((b) => `${b.name}: planned ${b.planned}, spent ${b.spent}, left ${b.remaining}`))}${section(
    'Balance ahead, from recurring items only', projection.map((m) => `${m.month.slice(0, 7)}: in ${m.income}, out ${m.outflow}, balance ${m.balance}`))}${
    previous ? `\nLast review (${previous.created_at.slice(0, 10)}): ${previous.review.headline}\n${previous.review.actions.map((a) => `- ${a.title}`).join('\n')}\nSay briefly whether the numbers show progress on it.\n` : ''}
## Your reply
Reply with only this JSON, in one code block, with nothing before or after it. My app reads it, so keep the same keys.
- "status" is "good", "watch" or "attention".
- 0 to 3 wins, 0 to 3 concerns, 1 to 3 actions, the most important first.
- Each text is one line under 250 characters; the summary is under 900.

${JSON.stringify(example, null, 2)}`
}
