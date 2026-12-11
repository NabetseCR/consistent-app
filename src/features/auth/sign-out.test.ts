import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { AuthService } from './auth-service'
import { signOutEverywhere } from './sign-out'

const serviceWith = (signOut: AuthService['signOut']) => ({ signOut }) as Pick<AuthService, 'signOut'>

describe('signOutEverywhere', () => {
  it('signs out and wipes every cached query (no personal data left in memory)', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(['profile'], { home_currency: 'USD' })
    const signOut = vi.fn(async () => {})

    await signOutEverywhere(serviceWith(signOut), queryClient)

    expect(signOut).toHaveBeenCalledOnce()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('still wipes the cache when the network sign-out fails, then reports the error', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(['profile'], { home_currency: 'USD' })
    const signOut = vi.fn(async () => {
      throw new Error('network down')
    })

    await expect(signOutEverywhere(serviceWith(signOut), queryClient)).rejects.toThrow('network down')
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })
})
