import { $, notify } from './ui'

let registration: Promise<ServiceWorkerRegistration | undefined> | undefined

// Keep a copy of the app for offline use. Register even if the notebook could
// not open, so that a fixed version can still arrive.
export function installOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  registration = new Promise((resolve) => {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').then(resolve, () => {
        notify('The editor is not available offline yet. Reload the page to try again.')
        resolve(undefined)
      })
    })
  })
}

// A new version waits until every window has closed, so that an open editor
// never loses files it still needs. Offer to switch when that is safe.
export async function offerUpdates(blocked: () => string | undefined) {
  const worker = await registration
  if (!worker) return
  const button = $('#update')
  function show() {
    // Without a controller this is the first visit, not an update.
    if (worker!.waiting && navigator.serviceWorker.controller) button.hidden = false
  }
  show()
  worker.addEventListener('updatefound', () => {
    worker.installing?.addEventListener('statechange', show)
  })
  let checked = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < 3600000) return
    checked = Date.now()
    void worker.update().catch(() => {})
  })
  button.onclick = async () => {
    const reason = blocked()
    if (reason) return notify(reason)
    const locks = await navigator.locks?.query()
    const name = 'folio:' + import.meta.env.BASE_URL
    if (locks?.held?.some((lock) => lock.name?.startsWith(name + ':recordings:')))
      return notify('Finish your recording, then update.')
    if ((locks?.held?.filter((lock) => lock.name === name).length ?? 0) > 1)
      return notify('Close your other editor windows, then update.')
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
    worker.waiting?.postMessage('update')
  }
}
