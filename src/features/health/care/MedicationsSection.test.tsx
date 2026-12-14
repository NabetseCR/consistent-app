import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Dose, DoseStatus, Medication, MedicationsRepo, NewMedication } from '../data/medications-repo'
import { MedicationsSection } from './MedicationsSection'

const today = '2026-12-14'
const med = (over: Partial<Medication>): Medication => ({
  id: crypto.randomUUID(), name: 'Amoxicillin', dose: '500 mg', times: ['08:00', '20:00'], days: null,
  starts_on: today, ends_on: null, ...over,
})

function fakes(medications: Medication[] = [], doses: Dose[] = []) {
  const added: NewMedication[] = []
  const marks: { id: string; status: DoseStatus }[] = []
  let topUps = 0
  const repo: MedicationsRepo = {
    load: async () => {
      topUps++
      // Fresh objects, like the network: mutating cached ones would hide changes from TanStack Query.
      return { timezone: 'America/Costa_Rica', doses: doses.map((d) => ({ ...d })), medications: medications.map((m) => ({ ...m })) }
    },
    mark: async (id, status) => {
      marks.push({ id, status })
      const d = doses.find((x) => x.id === id)
      if (d) d.status = status
    },
    add: async (m) => {
      added.push(m)
      medications.push(med(m))
    },
    archive: async (id) => {
      medications = medications.filter((m) => m.id !== id)
    },
  }
  return { repo, added, marks, topUps: () => topUps }
}

// 14:00 UTC is 08:00 in Costa Rica; 02:00 UTC next day is 20:00.
const dose = (over: Partial<Dose>): Dose => ({
  id: crypto.randomUUID(), medication_id: 'm1', name: 'Amoxicillin', dose: '500 mg', due_at: '2026-12-14T14:00:00Z', status: 'pending', ...over,
})

async function renderSection(f = fakes()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MedicationsSection repo={f.repo} today={today} />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'New medication' })
  return f
}

describe('MedicationsSection', () => {
  it("lists today's doses at local times, in order", async () => {
    await renderSection(fakes([], [dose({ due_at: '2026-12-15T02:00:00Z' }), dose({})]))
    const items = within(screen.getByRole('list', { name: "Today's doses" })).getAllByRole('listitem')
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual(['Amoxicillin at 08:00', 'Amoxicillin at 20:00'])
    expect(items[0]).toHaveTextContent('500 mg')
  })

  it('SPEC #12: a dose can be marked taken, and undone', async () => {
    const d = dose({})
    const { marks } = await renderSection(fakes([], [d]))
    const item = screen.getByRole('listitem', { name: 'Amoxicillin at 08:00' })
    await userEvent.click(within(item).getByRole('button', { name: 'Taken' }))
    expect(await within(item).findByText('Taken')).toBeInTheDocument()
    await userEvent.click(await within(item).findByRole('button', { name: 'Undo' }))
    expect(marks).toEqual([{ id: d.id, status: 'taken' }, { id: d.id, status: 'pending' }])
  })

  it('a dose can be skipped', async () => {
    const { marks } = await renderSection(fakes([], [dose({})]))
    await userEvent.click(within(screen.getByRole('listitem', { name: 'Amoxicillin at 08:00' })).getByRole('button', { name: 'Skip' }))
    expect(marks.map((m) => m.status)).toEqual(['skipped'])
    expect(await screen.findByText('Skipped')).toBeInTheDocument()
  })

  it('tops up the dose window every time it loads', async () => {
    const f = await renderSection()
    expect(f.topUps()).toBe(1)
    expect(screen.getByText('No doses due today.')).toBeInTheDocument()
  })

  it('adds a twice-daily medication', async () => {
    const { added } = await renderSection()
    const form = screen.getByRole('form', { name: 'New medication' })
    await userEvent.type(within(form).getByLabelText('Medication name'), 'Amoxicillin')
    await userEvent.type(within(form).getByLabelText('Dose'), '500 mg')
    for (const t of ['08:00', '20:00']) {
      await userEvent.clear(within(form).getByLabelText('Time'))
      await userEvent.type(within(form).getByLabelText('Time'), t)
      await userEvent.click(within(form).getByRole('button', { name: 'Add time' }))
    }
    await userEvent.type(within(form).getByLabelText('Ends on (optional)'), '2026-12-21')
    await userEvent.click(within(form).getByRole('button', { name: 'Add medication' }))
    expect(added).toEqual([{ name: 'Amoxicillin', dose: '500 mg', times: ['08:00', '20:00'], days: null, starts_on: today, ends_on: '2026-12-21' }])
    expect(await screen.findByText('08:00, 20:00 · every day')).toBeInTheDocument()
  })

  it('adds one on specific weekdays', async () => {
    const { added } = await renderSection()
    const form = screen.getByRole('form', { name: 'New medication' })
    await userEvent.type(within(form).getByLabelText('Medication name'), 'Vitamin D')
    await userEvent.type(within(form).getByLabelText('Dose'), '1 tablet')
    await userEvent.clear(within(form).getByLabelText('Time'))
    await userEvent.type(within(form).getByLabelText('Time'), '09:00')
    await userEvent.click(within(form).getByRole('button', { name: 'Add time' }))
    await userEvent.click(within(form).getByRole('radio', { name: 'Specific days' }))
    for (const d of ['Mon', 'Wed', 'Fri']) await userEvent.click(within(form).getByRole('checkbox', { name: d }))
    await userEvent.click(within(form).getByRole('button', { name: 'Add medication' }))
    expect(added[0]?.days).toEqual([1, 3, 5])
    expect(await screen.findByText('09:00 · Mon, Wed, Fri')).toBeInTheDocument()
  })

  it.each([
    ['name', 'Give the medication a name.'],
    ['dose', 'Say the dose, for example 500 mg.'],
    ['time', 'Add at least one time.'],
    ['days', 'Pick at least one day.'],
    ['ends', 'The end date cannot come before the start.'],
  ])('rejects a missing or wrong %s', async (field, message) => {
    const { added } = await renderSection()
    const form = screen.getByRole('form', { name: 'New medication' })
    if (field !== 'name') await userEvent.type(within(form).getByLabelText('Medication name'), 'X')
    if (field !== 'dose') await userEvent.type(within(form).getByLabelText('Dose'), '1')
    if (field !== 'time') {
      await userEvent.type(within(form).getByLabelText('Time'), '08:00')
      await userEvent.click(within(form).getByRole('button', { name: 'Add time' }))
    }
    if (field === 'days') await userEvent.click(within(form).getByRole('radio', { name: 'Specific days' }))
    if (field === 'ends') await userEvent.type(within(form).getByLabelText('Ends on (optional)'), '2026-12-01')
    await userEvent.click(within(form).getByRole('button', { name: 'Add medication' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(message)
    expect(added).toHaveLength(0)
  })

  it('archives a medication after confirming', async () => {
    await renderSection(fakes([med({})]))
    const list = screen.getByRole('list', { name: 'Medications' })
    await userEvent.click(within(list).getByRole('button', { name: 'Archive Amoxicillin' }))
    await userEvent.click(within(list).getByRole('button', { name: 'Confirm archive' }))
    expect(await screen.findByText('No medications.')).toBeInTheDocument()
  })
})
