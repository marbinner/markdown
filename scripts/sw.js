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

// GitHub takes a refresh token once and answers with the next one. Ask from here,
// so that a page which reloads or closes in the meantime cannot lose the answer.
const renewals = new Map()
function renew(address, body) {
  let answer = renewals.get(body)
  if (!answer) {
    answer = fetch(address, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body,
    }).then(async (res) => ({ status: res.status, text: await res.text() }))
    renewals.set(body, answer)
    const forget = () => renewals.delete(body)
    answer.then(({ status }) => status === 200 || forget(), forget)
  }
  return answer
}
const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
// Save the new sign-in the way src/sync/session.ts does it, with the key that is
// there. If the page is still open, it does the same with the same answer.
async function keep(body, { status, text }) {
  const { refresh_token } = JSON.parse(body)
  if (!refresh_token || status !== 200) return
  const db = await done(indexedDB.open('folio:' + new URL(scope).pathname))
  try {
    const meta = (mode) => db.transaction('meta', mode).objectStore('meta')
    const record = await done(meta('readonly').get('session'))
    if (!record?.saved) return
    const { key, iv, ciphertext } = record.saved
    const additionalData = new TextEncoder().encode(JSON.stringify([record.repo, record.id]))
    const old = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, ciphertext)
    if (JSON.parse(new TextDecoder().decode(old)).refresh !== refresh_token) return
    const next = JSON.parse(text)
    const session = {
      token: next.access_token,
      refresh: next.refresh_token,
      expires: next.expires_in && Date.now() + next.expires_in * 1000,
    }
    const algorithm = { name: 'AES-GCM', iv: crypto.getRandomValues(new Uint8Array(12)), additionalData }
    const data = new TextEncoder().encode(JSON.stringify(session))
    const saved = {
      key,
      iv: algorithm.iv,
      ciphertext: await crypto.subtle.encrypt(algorithm, key, data),
    }
    // Someone may have signed out in the meantime.
    const store = meta('readwrite')
    const now = await done(store.get('session'))
    if (String(now?.saved?.iv) === String(iv)) await done(store.put({ ...record, saved }, 'session'))
  } finally {
    db.close()
  }
}
const isRenewal = ({ method, url }) =>
  method === 'POST' && new URL(url).pathname === '/token' && !url.startsWith(scope)

// Other apps share text and sounds with the installed editor. They never go to a
// server. They wait here until the page takes them, in the form that
// src/ui/shared.ts knows. A later worker leaves them alone.
// Returns the address to open. The app only takes what belongs to it without a question.
async function keepShared(request) {
  const id = crypto.randomUUID()
  const data = await request.formData()
  const [title, text, url] = ['title', 'text', 'url'].map((name) => String(data.get(name) ?? ''))
  const files = data.getAll('files').filter((file) => file instanceof File && file.size)
  const opening = indexedDB.open('folio-shared:' + new URL(scope).pathname, 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore('shares', { autoIncrement: true })
  const db = await done(opening)
  try {
    const tx = db.transaction('shares', 'readwrite')
    tx.objectStore('shares').add({ id, title, text, url, files })
    // A full disk only shows at the end.
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
  return scope + '?shared=' + id
}
const isShared = ({ method, url }) => method === 'POST' && url === scope + 'share'

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (isShared(request))
    return event.respondWith(
      keepShared(request).then(
        (address) => Response.redirect(address, 303),
        () => Response.redirect(scope + '?shared=failed', 303),
      ),
    )
  if (isRenewal(request)) {
    const answer = request.text().then(async (body) => {
      const result = await renew(request.url, body)
      event.waitUntil(keep(body, result).catch(() => {}))
      return result
    })
    event.waitUntil(answer.catch(() => {}))
    return event.respondWith(answer.then(({ status, text }) => new Response(text || null, { status })))
  }
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const isIndex = request.mode === 'navigate' && url.origin + url.pathname === scope
  const key = isIndex ? scope + 'index.html' : url.href
  if (!assets.has(key)) return
  event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(key)) || fetch(key)))
})
