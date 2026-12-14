// Headwind offline shell. The app itself is cached so it opens with no
// signal; the last plan lives in localStorage. API calls always go to the
// network (forecasts must be fresh); map tiles fall back to cache.
const SHELL = 'headwind-shell-v1'
const TILES = 'headwind-tiles-v1'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/index.html', '/favicon.svg', '/headwind-logo.svg', '/manifest.webmanifest'])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== TILES).map((k) => caches.delete(k)))),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return

  // Map tiles and styles: network first, cached copy when offline.
  if (url.hostname.endsWith('openfreemap.org')) {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone()
          caches.open(TILES).then((c) => c.put(e.request, copy))
          return res
        })
        .catch(() => caches.match(e.request)),
    )
    return
  }

  if (url.origin !== self.location.origin) return

  // App shell and hashed assets: cache first, refreshed in the background.
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const net = fetch(e.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(SHELL).then((c) => c.put(e.request, copy))
          }
          return res
        })
        .catch(() => hit || caches.match('/index.html'))
      return hit || net
    }),
  )
})
