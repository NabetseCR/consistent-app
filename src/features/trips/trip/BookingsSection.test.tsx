import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Booking, BookingsRepo, NewBooking } from '../data/bookings-repo'
import { BookingsSection } from './BookingsSection'

function fakeRepo(seed: Booking[] = []) {
  const rows = [...seed]
  const added: NewBooking[] = []
  const repo: BookingsRepo = {
    load: async () => structuredClone(rows),
    add: async (_book, _trip, booking) => {
      added.push(booking)
      rows.push({ id: `b-${rows.length + 1}`, ...booking })
    },
    remove: async (id) => {
      rows.splice(rows.findIndex((b) => b.id === id), 1)
    },
  }
  return { repo, added }
}

async function renderSection(repo: BookingsRepo) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BookingsSection repo={repo} bookId="book-1" tripId="t-japan" />
    </QueryClientProvider>,
  )
  await screen.findByRole('form', { name: 'New booking' })
  return screen.getByRole('region', { name: 'Bookings' })
}

const field = (region: HTMLElement, label: string) => within(within(region).getByRole('form', { name: 'New booking' })).getByLabelText(label)
const submit = (region: HTMLElement) =>
  userEvent.click(within(within(region).getByRole('form', { name: 'New booking' })).getByRole('button', { name: 'Add booking' }))

describe('BookingsSection', () => {
  it('starts empty', async () => {
    const region = await renderSection(fakeRepo().repo)
    expect(region).toHaveTextContent('No bookings yet.')
  })

  it('adds a flight with its code, times and link', async () => {
    const { repo, added } = fakeRepo()
    const region = await renderSection(repo)
    await userEvent.selectOptions(field(region, 'Type'), 'Flight')
    await userEvent.type(field(region, 'With'), 'Avianca')
    await userEvent.type(field(region, 'Confirmation code (optional)'), 'ABC123')
    await userEvent.type(field(region, 'Starts (optional)'), '2027-01-14T09:30')
    await userEvent.type(field(region, 'Ends (optional)'), '2027-01-14T15:05')
    await userEvent.type(field(region, 'Link (optional)'), 'https://avianca.com/trip/ABC123')
    await submit(region)

    expect(added).toEqual([
      {
        kind: 'flight', provider: 'Avianca', confirmation_code: 'ABC123',
        starts_at: new Date('2027-01-14T09:30').toISOString(), ends_at: new Date('2027-01-14T15:05').toISOString(),
        url: 'https://avianca.com/trip/ABC123', notes: null,
      },
    ])
    const item = within(await within(region).findByRole('list', { name: 'Bookings' })).getByRole('listitem')
    expect(item).toHaveTextContent('Flight · Avianca')
    expect(item).toHaveTextContent('Code ABC123')
    expect(item).toHaveTextContent('Jan 14, 9:30 AM – 3:05 PM')
    const link = within(item).getByRole('link', { name: 'Open booking' })
    expect(link).toHaveAttribute('href', 'https://avianca.com/trip/ABC123')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(field(region, 'With')).toHaveValue('')
  })

  it('needs who it is with', async () => {
    const region = await renderSection(fakeRepo().repo)
    await submit(region)
    expect(within(region).getByRole('alert')).toHaveTextContent('Enter the airline, hotel or company.')
  })

  // eslint-disable-next-line no-script-url -- the input this test proves is rejected
  it.each(['javascript:alert(1)', 'avianca.com'])('rejects the link %j', async (url) => {
    const { repo, added } = fakeRepo()
    const region = await renderSection(repo)
    await userEvent.type(field(region, 'With'), 'Hotel Kyoto')
    await userEvent.type(field(region, 'Link (optional)'), url)
    await submit(region)
    expect(within(region).getByRole('alert')).toHaveTextContent('Links must start with http:// or https://.')
    expect(added).toEqual([])
  })

  it('rejects an end before the start', async () => {
    const region = await renderSection(fakeRepo().repo)
    await userEvent.type(field(region, 'With'), 'Hotel Kyoto')
    await userEvent.type(field(region, 'Starts (optional)'), '2027-01-16T15:00')
    await userEvent.type(field(region, 'Ends (optional)'), '2027-01-14T11:00')
    await submit(region)
    expect(within(region).getByRole('alert')).toHaveTextContent('The booking must end after it starts.')
  })

  it('removes a booking', async () => {
    const region = await renderSection(
      fakeRepo([{ id: 'b-1', kind: 'lodging', provider: 'Hotel Kyoto', confirmation_code: null, starts_at: null, ends_at: null, url: null, notes: 'Late check-in' }]).repo,
    )
    expect(region).toHaveTextContent('Lodging · Hotel Kyoto')
    expect(region).toHaveTextContent('Late check-in')
    await userEvent.click(within(region).getByRole('button', { name: 'Remove Hotel Kyoto' }))
    expect(await within(region).findByText('No bookings yet.')).toBeInTheDocument()
  })
})
