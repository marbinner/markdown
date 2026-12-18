import { openDB, type DBSchema } from 'idb'
import { visible, type Note } from './notebook'
import type { Encrypted, StoredSession } from './session'
import type { Change, Entry, Undo } from './agent/notebook'
import { sample } from './sample'

interface Schema extends DBSchema {
  chat: { key: number; value: Entry }
  notes: { key: string; value: Note }
  meta: { key: 'session' | 'recent' | 'openrouter'; value: StoredSession | string[] | Encrypted }
}

const dbName = 'folio:' + import.meta.env.BASE_URL
// Notify the read-only trace window after a commit. Note contents and
// credentials never travel on this channel.
export const traceChannel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel(dbName + ':trace') : undefined
export function openDatabase() {
  return openDB<Schema>(dbName, 2, {
    upgrade(db, old) {
      db.createObjectStore('chat', { autoIncrement: true })
      if (old >= 1) return
      db.createObjectStore('notes', { keyPath: 'path' })
      db.createObjectStore('meta')
    },
  })
}

export async function openStore() {
  const db = await openDatabase()
  const all = await db.getAll('notes')
  const history = await db.get('meta', 'recent')
  const recent = Array.isArray(history) ? history.filter((path) => typeof path === 'string') : []
  const notes = new Map(all.map((n) => [n.path, n]))
  if (history === undefined && all.length) {
    try {
      const last = localStorage.getItem('lastNote')
      if (last && notes.has(last)) recent.push(last)
    } catch {
      // Legacy selection is optional. The notes themselves are in IndexedDB.
    }
  }
  // An initialized but empty notebook means the user deleted the last note.
  if (!all.length && history === undefined) {
    const note = { path: 'Gaussian integral.md', text: sample, cursor: 0, example: true }
    notes.set(note.path, note)
    await db.put('notes', note)
  }
  async function writeBatch(entry: Change | Undo | undefined, changes: Note[]) {
    const tx = db.transaction(entry ? ['notes', 'chat'] : ['notes'], 'readwrite')
    const files = tx.objectStore('notes')
    const requests: Promise<unknown>[] = [tx.done]
    try {
      if (entry) requests.push(tx.objectStore('chat').add(entry))
      for (const note of changes)
        requests.push(note.deleted && !note.dirty ? files.delete(note.path) : files.put(note))
    } catch (error) {
      // Synchronous failures while queuing a request don't abort the earlier
      // writes automatically. Never leave a partial rename or orphan undo.
      tx.abort()
      await Promise.allSettled(requests)
      throw error
    }
    tx.commit?.()
    await Promise.all(requests)
  }
  return {
    db,
    notes,
    recent,
    agentBusy: false,
    clearing: false,
    failed: new Map<string, Note>(),
    failedEdit: undefined as Change | Undo | undefined,
    get needsRetry() {
      return this.failed.size > 0 || !!this.failedEdit
    },
    async clearChat() {
      await db.clear('chat')
      this.failedEdit = undefined
    },
    async clear() {
      this.clearing = true
      try {
        const tx = db.transaction(['notes', 'meta', 'chat'], 'readwrite')
        await Promise.all([
          tx.objectStore('notes').clear(),
          tx.objectStore('meta').clear(),
          tx.objectStore('chat').clear(),
          tx.done,
        ])
        traceChannel?.postMessage('clear')
      } catch (error) {
        this.clearing = false
        throw error
      }
      try {
        localStorage.removeItem('lastNote')
      } catch {
        // A blocked legacy store cannot undo a committed database clear.
      }
    },
    async opened(path: string) {
      const other = recent.filter((p) => p !== path && visible(notes.get(p)))
      recent.splice(0, recent.length, path, ...other.slice(0, 99))
      const tx = db.transaction('meta', 'readwrite')
      const request = tx.store.put(recent, 'recent')
      tx.commit?.()
      await Promise.all([request, tx.done])
    },
    async apply(...changes: Note[]) {
      // An agent edit is visible immediately. If its transaction failed,
      // retry the undo record with every affected file, using any newer text.
      const retry = this.failedEdit
      if (!retry) return this.commit(undefined, ...changes)
      this.failedEdit = undefined
      const batch = new Map(changes.map((note) => [note.path, note]))
      for (const [path, original] of this.failed)
        if (!batch.has(path)) batch.set(path, notes.get(path) ?? original)
      await this.commit(retry, ...batch.values())
      traceChannel?.postMessage('append')
    },
    async commit(entry: Change | Undo | undefined, ...changes: Note[]) {
      // Update the in-memory notebook synchronously. A failed transaction
      // stays visible until every affected path has been successfully saved.
      for (const note of changes) {
        if (note.deleted && !note.dirty) notes.delete(note.path)
        else notes.set(note.path, note)
      }
      try {
        await writeBatch(entry, changes)
        for (const note of changes) this.failed.delete(note.path)
      } catch (error) {
        if (entry) this.failedEdit = entry
        for (const note of changes) this.failed.set(note.path, note)
        throw error
      }
    },
  }
}
export type Store = Awaited<ReturnType<typeof openStore>>
