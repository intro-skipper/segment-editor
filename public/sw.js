// Older versions installed a service worker. The browser still fetches this file
// for it, so it unregisters itself, reloads the open pages and clears its caches.
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) await caches.delete(name)
      await self.registration.unregister()
      for (const client of await self.clients.matchAll({ type: 'window' })) {
        void client.navigate(client.url)
      }
    })(),
  )
})
