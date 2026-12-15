// Push reminders, imported into the generated service worker
// (vite.config.ts → workbox.importScripts). Plain JS: it is served as is.

/** Only paths inside this app: a pushed URL must never open another site. */
const appPath = (url) => (typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : '/')

const readJson = (event) => {
  try {
    return (event.data && event.data.json()) || {}
  } catch {
    return {}
  }
}

self.addEventListener('push', (event) => {
  const data = readJson(event)
  // Always show a notification: iOS revokes push for apps that receive one silently.
  event.waitUntil(
    self.registration.showNotification(typeof data.title === 'string' ? data.title : 'ConsistentApp', {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      icon: '/pwa-192x192.png',
      data: { url: appPath(data.url) },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = appPath(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const [win] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (!win) return self.clients.openWindow(url)
      await win.focus()
      if ('navigate' in win) await win.navigate(url)
    })(),
  )
})
