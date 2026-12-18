import { openDB, type DBSchema } from 'idb'
import type { Note } from './notebook'
import type { StoredSession } from './session'
import { sample } from './sample'

interface Schema extends DBSchema {
  notes: { key: string; value: Note }
  meta: { key: 'session' | 'recent'; value: StoredSession | string[] }
}

export async function openStore() {
  const db = await openDB<Schema>('folio:' + import.meta.env.BASE_URL, 1, {
    upgrade(db) {
      db.createObjectStore('notes', { keyPath: 'path' })
      db.createObjectStore('meta')
    },
  })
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
    async opened(path: string) {
      const other = recent.filter((p) => p !== path && notes.has(p) && !notes.get(p)?.deleted)
      recent.splice(0, recent.length, path, ...other.slice(0, 99))
      const tx = db.transaction('meta', 'readwrite')
      void tx.store.put(recent, 'recent')
      tx.commit?.()
      await tx.done
    },
    async apply(...changes: Note[]) {
      const tx = db.transaction('notes', 'readwrite')
      for (const note of changes) {
        if (note.deleted && !note.dirty) {
          notes.delete(note.path)
          void tx.store.delete(note.path)
        } else {
          notes.set(note.path, note)
          void tx.store.put(note)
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
