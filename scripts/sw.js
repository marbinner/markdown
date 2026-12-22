// files and version are supplied at build time by offline.mjs.
const scope = self.registration.scope
const prefix = 'folio-' + scope + '-'
const cacheName = prefix + version
const assets = new Set(files.map((file) => new URL(file, scope).href))
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(Array.from(assets, (url) => new Request(url, { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})
// The editor asks for this once no other window needs the old files.
self.addEventListener('message', (event) => {
  if (event.data === 'update') event.waitUntil(self.skipWaiting())
})
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const isIndex = request.mode === 'navigate' && url.origin + url.pathname === scope
  const key = isIndex ? scope + 'index.html' : url.href
  if (!assets.has(key)) return
  event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(key)) || fetch(key)))
})
