import { openDB, type DBSchema } from 'idb'
import type { Note } from './notebook'
import type { Encrypted, StoredSession } from './session'
import type { Entry } from './agent/notebook'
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
  if (!all.length) {
    const note = { path: 'Gaussian integral.md', text: sample, cursor: 0, example: true }
    notes.set(note.path, note)
    await db.put('notes', note)
  }
  return {
    db,
    notes,
    recent,
    agentBusy: false,
    async opened(path: string) {
      const other = recent.filter((p) => p !== path && notes.has(p) && !notes.get(p)?.deleted)
      recent.splice(0, recent.length, path, ...other.slice(0, 99))
      const tx = db.transaction('meta', 'readwrite')
      void tx.store.put(recent, 'recent')
      tx.commit?.()
      await tx.done
    },
    apply(...changes: Note[]) {
      return this.commit(undefined, ...changes)
    },
    async commit(entry: Entry | undefined, ...changes: Note[]) {
      const tx = db.transaction(['notes', 'chat'], 'readwrite')
      const files = tx.objectStore('notes')
      if (entry) void tx.objectStore('chat').add(entry)
      for (const note of changes) {
        if (note.deleted && !note.dirty) {
          notes.delete(note.path)
          void files.delete(note.path)
        } else {
          notes.set(note.path, note)
          void files.put(note)
        }
      }
      // All requests are queued synchronously. Start committing before a
      // quick reload can discard the transaction with the old page.
      tx.commit?.()
      await tx.done
    },
  }
}
export type Store = Awaited<ReturnType<typeof openStore>>
