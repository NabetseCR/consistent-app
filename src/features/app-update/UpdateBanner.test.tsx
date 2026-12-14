import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { UpdateBanner } from './UpdateBanner'

describe('UpdateBanner', () => {
  it('stays hidden while there is no new version', () => {
    render(<UpdateBanner visible={false} onReload={vi.fn()} onDismiss={vi.fn()} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('announces a new version and reloads into it on tap', async () => {
    const onReload = vi.fn()
    render(<UpdateBanner visible onReload={onReload} onDismiss={vi.fn()} />)

    expect(screen.getByRole('status')).toHaveTextContent('A new version is available.')
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(onReload).toHaveBeenCalledOnce()
  })

  it('can be dismissed until the next launch', async () => {
    const onDismiss = vi.fn()
    render(<UpdateBanner visible onReload={vi.fn()} onDismiss={onDismiss} />)

    await userEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})
