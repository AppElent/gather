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
        const target = new URL(url, self.location.origin)
        const page = (href) => {
          const { pathname, search } = new URL(href)
          return pathname + search
        }
        const open = windows.find(
          (client) => page(client.url) === target.pathname + target.search,
        )
        if (open) return open.focus()
        return self.clients.openWindow(target.href)
      }),
  )
})
