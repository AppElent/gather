// Loaded into the generated service worker (`scripts/generate-sw.mjs`,
// `importScripts`). A recipe timer's notification (APP-1827) carries the
// recipe's path in `data.url`: a click focuses a tab already on it, or
// opens one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url
  if (typeof url !== 'string') return
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windows) => {
        const target = new URL(url, self.location.origin).href
        const open = windows.find((client) => client.url === target)
        if (open) return open.focus()
        return self.clients.openWindow(target)
      }),
  )
})
