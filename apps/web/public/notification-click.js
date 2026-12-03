// Loaded into the generated service worker (workbox.importScripts) to open the right page when a reminder is tapped.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const href = event.notification.data && event.notification.data.href
  // Same-origin paths only: "/x" yes, "//evil.com" and absolute URLs no.
  const path = typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') ? href : '/'
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => client.url.startsWith(self.registration.scope)) || windows[0]
    if (existing) {
      await existing.focus()
      if ('navigate' in existing) {
        try { await existing.navigate(path) } catch (error) { /* focus is enough */ }
      }
      return
    }
    await self.clients.openWindow(path)
  })())
})
