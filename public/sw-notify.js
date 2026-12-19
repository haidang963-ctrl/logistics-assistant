// Phase 2B: tapping a system notification opens the app on the right reminder.
// Loaded into the generated service worker (vite.config.ts: workbox.importScripts).
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/reminders'
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus()
        c.postMessage({ type: 'la-open', url })
        return
      }
    }
    await self.clients.openWindow(url)
  })())
})
