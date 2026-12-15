import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { PackingItem, PackingRepo, PackingTemplate } from '../data/packing-repo'
import { PackingSection } from './PackingSection'

function fakeRepo(seed: { items?: string[]; templates?: Record<string, string[]> } = {}) {
  let seq = 0
  const items: PackingItem[] = (seed.items ?? []).map((name) => ({ id: `p-${++seq}`, name, packed: false }))
  const templates = new Map<string, { template: PackingTemplate; names: string[] }>(
    Object.entries(seed.templates ?? {}).map(([name, names], i) => [`tpl-${i}`, { template: { id: `tpl-${i}`, name }, names }]),
  )
  const add = (name: string) => {
    if (items.some((i) => i.name === name)) throw new Error('Already on the packing list.')
    items.push({ id: `p-${++seq}`, name, packed: false })
  }
  const repo: PackingRepo = {
    load: async () => ({ items: structuredClone(items), templates: [...templates.values()].map((t) => ({ ...t.template })) }),
    addItem: async (_book, _trip, name) => add(name),
    setPacked: async (id, packed) => {
      items.find((i) => i.id === id)!.packed = packed
    },
    removeItem: async (id) => {
      items.splice(items.findIndex((i) => i.id === id), 1)
    },
    copyTemplate: async (_trip, templateId) => {
      const fresh = templates.get(templateId)!.names.filter((n) => !items.some((i) => i.name === n))
      fresh.forEach(add)
      return fresh.length
    },
    saveAsTemplate: async (_book, name, names) => {
      if ([...templates.values()].some((t) => t.template.name === name)) throw new Error('You already have a template with that name.')
      const id = `tpl-${templates.size}`
      templates.set(id, { template: { id, name }, names })
    },
  }
  return { repo, items, templates }
}

async function renderSection(repo: PackingRepo) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PackingSection repo={repo} bookId="book-1" tripId="t-japan" />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'Add to packing list' })
  return screen.getByRole('region', { name: 'Packing' })
}

async function addItem(region: HTMLElement, name: string) {
  const form = within(region).getByRole('form', { name: 'Add to packing list' })
  await userEvent.type(within(form).getByLabelText('Item'), name)
  await userEvent.click(within(form).getByRole('button', { name: 'Add' }))
}

describe('PackingSection', () => {
  it('starts empty, with nothing to copy or save', async () => {
    const region = await renderSection(fakeRepo().repo)
    expect(region).toHaveTextContent('Nothing on the packing list yet.')
    expect(within(region).queryByRole('form', { name: 'Copy a template' })).not.toBeInTheDocument()
    expect(within(region).queryByRole('form', { name: 'Save as template' })).not.toBeInTheDocument()
  })

  it('adds items, and rejects an empty or repeated one', async () => {
    const region = await renderSection(fakeRepo().repo)
    await addItem(region, '   ')
    expect(within(region).getByRole('alert')).toHaveTextContent('Name the item.')
    await userEvent.clear(within(region).getByLabelText('Item'))
    await addItem(region, 'Passport')
    const list = await within(region).findByRole('list', { name: 'Packing list' })
    expect(within(list).getByRole('checkbox', { name: 'Passport' })).not.toBeChecked()
    // The field clears once the item is saved.
    await waitFor(() => expect(within(region).getByLabelText('Item')).toHaveValue(''))
    await addItem(region, 'Passport')
    expect(await within(region).findByRole('alert')).toHaveTextContent('Already on the packing list.')
  })

  it('checks items off and counts what is packed', async () => {
    const { repo, items } = fakeRepo({ items: ['Passport', 'Charger'] })
    const region = await renderSection(repo)
    expect(region).toHaveTextContent('0 of 2 packed')
    await userEvent.click(within(region).getByRole('checkbox', { name: 'Charger' }))
    expect(await within(region).findByText('1 of 2 packed')).toBeInTheDocument()
    expect(within(region).getByRole('checkbox', { name: 'Charger' })).toBeChecked()
    expect(items.find((i) => i.name === 'Charger')?.packed).toBe(true)
  })

  it('undoes a check-off that could not be saved', async () => {
    const { repo } = fakeRepo({ items: ['Passport'] })
    repo.setPacked = async () => {
      throw new Error('Could not save. Try again.')
    }
    const region = await renderSection(repo)
    await userEvent.click(within(region).getByRole('checkbox', { name: 'Passport' }))
    expect(await within(region).findByRole('alert')).toHaveTextContent('Could not save. Try again.')
    await waitFor(() => expect(within(region).getByRole('checkbox', { name: 'Passport' })).not.toBeChecked())
  })

  it('removes an item', async () => {
    const region = await renderSection(fakeRepo({ items: ['Passport', 'Charger'] }).repo)
    await userEvent.click(within(region).getByRole('button', { name: 'Remove Charger' }))
    expect(await within(region).findByText('0 of 1 packed')).toBeInTheDocument()
    expect(within(region).queryByRole('checkbox', { name: 'Charger' })).not.toBeInTheDocument()
  })

  it('copies a template, skipping what is already on the list', async () => {
    const region = await renderSection(fakeRepo({ items: ['Passport'], templates: { Beach: ['Passport', 'Sunscreen', 'Swimsuit'] } }).repo)
    const form = within(region).getByRole('form', { name: 'Copy a template' })
    await userEvent.selectOptions(within(form).getByLabelText('Template'), 'Beach')
    await userEvent.click(within(form).getByRole('button', { name: 'Copy' }))
    expect(await within(region).findByRole('status')).toHaveTextContent('Added 2 items from Beach.')
    expect(within(region).getByRole('checkbox', { name: 'Swimsuit' })).toBeInTheDocument()

    await userEvent.click(within(form).getByRole('button', { name: 'Copy' }))
    expect(await within(region).findByText('Everything in Beach is already on the list.')).toBeInTheDocument()
  })

  it('saves the list as a new template', async () => {
    const { repo, templates } = fakeRepo({ items: ['Passport', 'Charger'] })
    const region = await renderSection(repo)
    const form = within(region).getByRole('form', { name: 'Save as template' })
    await userEvent.type(within(form).getByLabelText('Template name'), ' City trip ')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(region).findByRole('status')).toHaveTextContent('Saved “City trip” as a template.')
    expect([...templates.values()].map((t) => [t.template.name, t.names])).toEqual([['City trip', ['Passport', 'Charger']]])
    const copy = await within(region).findByRole('form', { name: 'Copy a template' })
    expect(within(within(copy).getByLabelText('Template')).getByRole('option', { name: 'City trip' })).toBeInTheDocument()
  })
})
