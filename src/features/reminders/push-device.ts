/** This browser's Web Push capability, behind a port so the card is testable. */
export type DeviceSubscription = { endpoint: string; p256dh: string; auth: string }

export type PushSupport = 'ok' | 'install' | 'unsupported'

export type PushDevice = {
  /** 'install': only the Home Screen app can get push (iPhone Safari). */
  support(): PushSupport
  permission(): NotificationPermission
  current(): Promise<DeviceSubscription | null>
  /** Asks for permission (must run from a tap on iOS) and subscribes with the app's public key. */
  subscribe(vapidPublicKey: string): Promise<DeviceSubscription>
  unsubscribe(): Promise<void>
}

const toKey = (base64url: string) => {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '='))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

const toDevice = (s: PushSubscription): DeviceSubscription => {
  const { endpoint, keys } = s.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('incomplete subscription')
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth }
}

export function createBrowserPushDevice(): PushDevice {
  const registration = () => navigator.serviceWorker.ready
  return {
    support() {
      const capable = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
      if (capable) return 'ok'
      const standalone = window.matchMedia('(display-mode: standalone)').matches
      return standalone ? 'unsupported' : 'install'
    },
    permission: () => Notification.permission,
    async current() {
      const s = await (await registration()).pushManager.getSubscription()
      return s ? toDevice(s) : null
    },
    async subscribe(vapidPublicKey) {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('permission')
      const s = await (await registration()).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(vapidPublicKey) })
      return toDevice(s)
    },
    async unsubscribe() {
      await (await (await registration()).pushManager.getSubscription())?.unsubscribe()
    },
  }
}
