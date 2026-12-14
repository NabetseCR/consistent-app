import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { ChapterRange, Plan, PlansRepo } from '../data/plans-repo'
import { PlansPage } from './PlansPage'

type Item = Plan['items'][number]

/** In-memory repo whose totals mirror the reading_plan_progress view. */
function fakes(seed: { name: string; chapters: [string, number][]; done?: number }[] = []) {
  let plans: { id: string; name: string; items: Item[] }[] = []
  const created: { name: string; range: ChapterRange }[] = []
  const toItems = (range: ChapterRange, start: number): Item[] =>
    Array.from({ length: range.to - range.from + 1 }, (_, i) => ({
      id: crypto.randomUUID(), position: start + i, book_code: range.book_code, chapter: range.from + i, done: false,
    }))
  for (const s of seed) {
    plans.push({
      id: crypto.randomUUID(), name: s.name,
      items: s.chapters.map(([book_code, chapter], i) => ({ id: crypto.randomUUID(), position: i + 1, book_code, chapter, done: i < (s.done ?? 0) })),
    })
  }
  const repo: PlansRepo = {
    load: async () =>
      plans.map((p) => {
        const done = p.items.filter((i) => i.done).length
        return {
          id: p.id, name: p.name, total: p.items.length, done,
          pct: p.items.length ? (Math.round((done * 10000) / p.items.length) / 100).toFixed(2) : '0',
          next_position: p.items.find((i) => !i.done)?.position ?? null,
          items: p.items.map((i) => ({ ...i })),
        }
      }),
    create: async (name, range) => {
      created.push({ name, range })
      plans.push({ id: crypto.randomUUID(), name, items: toItems(range, 1) })
    },
    addReadings: async (planId, range, start) => {
      plans.find((p) => p.id === planId)?.items.push(...toItems(range, start))
    },
    setDone: async (itemId, done) => {
      for (const p of plans) for (const i of p.items) if (i.id === itemId) i.done = done
    },
    archive: async (planId) => {
      plans = plans.filter((p) => p.id !== planId)
    },
  }
  return { repo, created }
}

const mark10: [string, number][] = Array.from({ length: 10 }, (_, i) => ['MRK', i + 1])

async function renderPage(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlansPage repo={f.repo} />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'New plan' })
  return f
}

describe('PlansPage', () => {
  it('SPEC #17: shows progress and the next reading of a 10-item plan', async () => {
    await renderPage(fakes([{ name: 'Gospel of Mark', chapters: mark10, done: 3 }]))
    const plan = screen.getByRole('listitem', { name: 'Gospel of Mark' })
    expect(within(plan).getByText('3 of 10 · 30%')).toBeInTheDocument()
    expect(within(plan).getByRole('meter', { name: 'Gospel of Mark' })).toHaveAttribute('aria-valuenow', '0.3')
    expect(within(plan).getByText('Next: Mark 4')).toBeInTheDocument()
  })

  it('marking the next reading done moves to the one after it', async () => {
    await renderPage(fakes([{ name: 'Gospel of Mark', chapters: mark10, done: 3 }]))
    const plan = screen.getByRole('listitem', { name: 'Gospel of Mark' })
    await userEvent.click(within(plan).getByRole('button', { name: 'Mark Mark 4 done' }))
    expect(await within(plan).findByText('Next: Mark 5')).toBeInTheDocument()
    expect(within(plan).getByText('4 of 10 · 40%')).toBeInTheDocument()
  })

  it('any reading can be ticked or unticked from the list', async () => {
    await renderPage(fakes([{ name: 'Gospel of Mark', chapters: mark10, done: 3 }]))
    const plan = screen.getByRole('listitem', { name: 'Gospel of Mark' })
    await userEvent.click(within(plan).getByText('Readings (10)'))
    await userEvent.click(within(plan).getByRole('checkbox', { name: 'Mark 1' }))
    expect(await within(plan).findByText('2 of 10 · 20%')).toBeInTheDocument()
    expect(within(plan).getByText('Next: Mark 1')).toBeInTheDocument()
  })

  it('says when a plan is complete', async () => {
    await renderPage(fakes([{ name: 'Jude', chapters: [['JUD', 1]], done: 1 }]))
    expect(within(screen.getByRole('listitem', { name: 'Jude' })).getByText('Plan complete')).toBeInTheDocument()
  })

  it('creates a plan from a chapter range', async () => {
    const { created } = await renderPage()
    expect(screen.getByText('No reading plans yet.')).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'New plan' })
    await userEvent.type(within(form).getByLabelText('Plan name'), 'Gospel of Mark')
    await userEvent.selectOptions(within(form).getByLabelText('Book'), 'Mark')
    await userEvent.selectOptions(within(form).getByLabelText('To chapter'), '16')
    await userEvent.click(within(form).getByRole('button', { name: 'Create plan' }))
    expect(created).toEqual([{ name: 'Gospel of Mark', range: { book_code: 'MRK', from: 1, to: 16 } }])
    expect(await screen.findByText('0 of 16 · 0%')).toBeInTheDocument()
  })

  it.each([
    [{ name: '', to: '1' }, 'Give the plan a name.'],
    [{ name: 'Backwards', from: '5', to: '2' }, 'The last chapter must not come before the first.'],
  ])('rejects %j', async (input, message) => {
    const { created } = await renderPage()
    const form = screen.getByRole('form', { name: 'New plan' })
    if (input.name) await userEvent.type(within(form).getByLabelText('Plan name'), input.name)
    await userEvent.selectOptions(within(form).getByLabelText('Book'), 'Mark')
    if ('from' in input && input.from) await userEvent.selectOptions(within(form).getByLabelText('From chapter'), input.from)
    await userEvent.selectOptions(within(form).getByLabelText('To chapter'), input.to)
    await userEvent.click(within(form).getByRole('button', { name: 'Create plan' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(created).toHaveLength(0)
  })

  it('appends more readings after the last one', async () => {
    await renderPage(fakes([{ name: 'Gospel of Mark', chapters: mark10, done: 10 }]))
    const plan = screen.getByRole('listitem', { name: 'Gospel of Mark' })
    await userEvent.click(within(plan).getByRole('button', { name: 'Add readings' }))
    const form = within(plan).getByRole('form', { name: 'Add readings to Gospel of Mark' })
    await userEvent.selectOptions(within(form).getByLabelText('Book'), 'Acts')
    await userEvent.selectOptions(within(form).getByLabelText('To chapter'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))
    expect(await within(plan).findByText('Next: Acts 1')).toBeInTheDocument()
    expect(within(plan).getByText('10 of 12 · 83.33%')).toBeInTheDocument()
  })

  it('archives a plan after confirming', async () => {
    await renderPage(fakes([{ name: 'Gospel of Mark', chapters: mark10 }]))
    const plan = screen.getByRole('listitem', { name: 'Gospel of Mark' })
    await userEvent.click(within(plan).getByRole('button', { name: 'Archive' }))
    await userEvent.click(within(plan).getByRole('button', { name: 'Confirm archive' }))
    expect(await screen.findByText('No reading plans yet.')).toBeInTheDocument()
  })
})
