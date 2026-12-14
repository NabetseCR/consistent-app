import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { UpdateBanner } from './UpdateBanner'

/**
 * Container: registers the service worker and offers a deployed version as
 * soon as it is downloaded. Without this the new version waits until every
 * window of the app is closed, which iOS rarely does.
 */
export function AppUpdate() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>()
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ onRegisteredSW: (_url, reg) => setRegistration(reg) })

  // iOS keeps a home-screen app suspended for days: check for a new version
  // each time it comes back to the foreground, not only on a cold start.
  useEffect(() => {
    if (!registration) return
    const check = () => {
      if (document.visibilityState === 'visible') void registration.update()
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [registration])

  return (
    <UpdateBanner
      visible={needRefresh}
      onReload={() => void updateServiceWorker(true)}
      onDismiss={() => setNeedRefresh(false)}
    />
  )
}
