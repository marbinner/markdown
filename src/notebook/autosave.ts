import type { Store } from './store'

// Coalesce cursor movement and typing into one write. Look up the latest
// version by path when the timer fires, since sync may have replaced the note.
export function autosave(store: Store, status: () => void, fail: (e: unknown) => void) {
  let pending: string | undefined
  let timer: number | undefined
  let writing = 0
  let typed = false
  function cancel() {
    clearTimeout(timer)
    timer = undefined
    pending = undefined
    typed = false
  }
  // A cursor move also starts the timer. Report the first edit after it, so
  // that the label never claims unsaved typing is saved.
  function schedule(path: string, edited = false) {
    if (pending && path !== pending) void flush()
    pending = path
    timer ??= window.setTimeout(flush, 150)
    if (!edited || typed) return
    typed = true
    status()
  }
  async function flush(manual = false) {
    const paths = new Set(manual ? store.failed.keys() : [])
    if (pending) paths.add(pending)
    cancel()
    if (store.clearing || !paths.size) return
    const notes = [...paths]
      .map((path) => store.notes.get(path) ?? store.failed.get(path))
      .filter((n) => !!n)
    if (!notes.length) return
    writing++
    try {
      await store.apply(...notes)
    } catch (e) {
      fail(e)
    } finally {
      writing--
      status()
    }
  }
  window.addEventListener('pagehide', () => {
    void flush()
    store.leave()
  })
  window.addEventListener('beforeunload', (e) => {
    void flush()
    if (store.needsRetry) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  return {
    schedule,
    flush,
    cancel,
    get busy() {
      return !!pending || writing > 0
    },
  }
}
