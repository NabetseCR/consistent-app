import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { DeviceSubscription, PushDevice } from './push-device'
import type { PushRepo } from './push-repo'

type Props = { device: PushDevice; repo: PushRepo; vapidKey: string }

/** Container: turns push reminders on or off for this device, and sends a test. */
export function RemindersCard({ device, repo, vapidKey }: Props) {
  const [current, setCurrent] = useState<DeviceSubscription | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const support = vapidKey ? device.support() : 'unsupported'
  const blocked = support === 'ok' && device.permission() === 'denied'

  useEffect(() => {
    if (!vapidKey || support !== 'ok' || blocked) return
    let live = true
    device.current().then(
      (s) => live && setCurrent(s),
      () => live && setCurrent(null),
    )
    return () => {
      live = false
    }
  }, [device, vapidKey, support, blocked])

  if (!vapidKey) return null // push is not configured for this deployment yet

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true)
    setNote(null)
    setError(null)
    try {
      await action()
    } catch {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  const turnOn = () =>
    run(async () => {
      const s = await device.subscribe(vapidKey)
      try {
        await repo.save(s)
      } catch (e) {
        await device.unsubscribe() // never leave a device subscribed that the server can't reach
        throw e
      }
      setCurrent(s)
    }, 'Could not turn on reminders. Try again.')

  const turnOff = (s: DeviceSubscription) =>
    run(async () => {
      await repo.remove(s.endpoint)
      await device.unsubscribe()
      setCurrent(null)
    }, 'Could not turn off reminders. Try again.')

  const sendTest = () =>
    run(async () => {
      const { sent } = await repo.sendTest()
      setNote(sent > 0 ? 'Test sent. It should arrive in a few seconds.' : 'No device received it. Turn reminders off and on again.')
    }, 'Could not send the test. Try again.')

  return (
    <Card role="region" aria-labelledby="reminders-heading">
      <CardHeader>
        <h2 id="reminders-heading" className="text-lg font-semibold">Reminders</h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {support === 'install' && (
          <p className="text-muted-foreground">
            To get reminders on iPhone, add ConsistentApp to your Home Screen (Share → Add to Home Screen) and open it from there.
          </p>
        )}
        {support === 'unsupported' && <p className="text-muted-foreground">This browser can’t show reminders.</p>}
        {blocked && (
          <p className="text-muted-foreground">
            Notifications are blocked for this app. Allow them in Settings → Notifications → ConsistentApp, then come back.
          </p>
        )}
        {support === 'ok' && !blocked && current === null && (
          <>
            <p className="text-muted-foreground">Get a notification when a dose or appointment is due. Lock screen text stays generic: no medication names.</p>
            <Button className="self-start" disabled={busy} onClick={() => void turnOn()}>
              Turn on reminders
            </Button>
          </>
        )}
        {support === 'ok' && !blocked && current && (
          <>
            <p>Reminders are on for this device.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy} onClick={() => void sendTest()}>
                Send a test
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => void turnOff(current)}>
                Turn off
              </Button>
            </div>
          </>
        )}
        {note && <p role="status">{note}</p>}
        {error && <p role="alert">{error}</p>}
      </CardContent>
    </Card>
  )
}
