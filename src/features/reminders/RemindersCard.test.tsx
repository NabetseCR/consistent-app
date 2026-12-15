import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { DeviceSubscription, PushDevice } from './push-device'
import type { PushRepo } from './push-repo'
import { RemindersCard } from './RemindersCard'

const sub: DeviceSubscription = { endpoint: 'https://web.push.apple.com/Q1', p256dh: 'BPk', auth: 'au7h' }

function fakes(over: Partial<PushDevice> = {}, current: DeviceSubscription | null = null) {
  let now = current
  const device: PushDevice = {
    support: () => 'ok',
    permission: () => 'default',
    current: vi.fn(async () => now),
    subscribe: vi.fn(async () => (now = sub)),
    unsubscribe: vi.fn(async () => {
      now = null
    }),
    ...over,
  }
  const repo: PushRepo = {
    save: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    sendTest: vi.fn(async () => ({ sent: 1 })),
  }
  return { device, repo }
}

const card = () => screen.findByRole('region', { name: 'Reminders' })

describe('RemindersCard', () => {
  it('turns reminders on: subscribes this device with the app key and saves it', async () => {
    const { device, repo } = fakes()
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    await userEvent.click(await within(await card()).findByRole('button', { name: 'Turn on reminders' }))
    expect(device.subscribe).toHaveBeenCalledWith('PUBKEY')
    expect(repo.save).toHaveBeenCalledWith(sub)
    expect(await card()).toHaveTextContent('Reminders are on for this device.')
  })

  it('sends a test reminder once on', async () => {
    const { device, repo } = fakes({}, sub)
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    await userEvent.click(await within(await card()).findByRole('button', { name: 'Send a test' }))
    expect(repo.sendTest).toHaveBeenCalled()
    expect(await card()).toHaveTextContent('Test sent. It should arrive in a few seconds.')
  })

  it('says so when no device received the test', async () => {
    const { device, repo } = fakes({}, sub)
    vi.mocked(repo.sendTest).mockResolvedValue({ sent: 0 })
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    await userEvent.click(await within(await card()).findByRole('button', { name: 'Send a test' }))
    expect(await card()).toHaveTextContent('No device received it. Turn reminders off and on again.')
  })

  it('turns reminders off: forgets this device on the server, then unsubscribes it', async () => {
    const { device, repo } = fakes({}, sub)
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    await userEvent.click(await within(await card()).findByRole('button', { name: 'Turn off' }))
    expect(repo.remove).toHaveBeenCalledWith(sub.endpoint)
    expect(device.unsubscribe).toHaveBeenCalled()
    expect(await within(await card()).findByRole('button', { name: 'Turn on reminders' })).toBeVisible()
  })

  it('shows an error and stays off when saving fails', async () => {
    const { device, repo } = fakes()
    vi.mocked(repo.save).mockRejectedValue(new Error('rls'))
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    await userEvent.click(await within(await card()).findByRole('button', { name: 'Turn on reminders' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not turn on reminders. Try again.')
    expect(device.unsubscribe).toHaveBeenCalled()
  })

  it('on iPhone Safari, explains reminders need the Home Screen app', async () => {
    const { device, repo } = fakes({ support: () => 'install' })
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    expect(await card()).toHaveTextContent('add ConsistentApp to your Home Screen')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('explains how to unblock notifications when they were denied', async () => {
    const { device, repo } = fakes({ permission: () => 'denied' })
    render(<RemindersCard device={device} repo={repo} vapidKey="PUBKEY" />)
    expect(await card()).toHaveTextContent('Notifications are blocked')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('renders nothing until push is configured (no public key)', () => {
    const { device, repo } = fakes()
    const { container } = render(<RemindersCard device={device} repo={repo} vapidKey="" />)
    expect(container).toBeEmptyDOMElement()
  })
})
