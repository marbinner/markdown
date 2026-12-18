import { openDB, type DBSchema } from 'idb'
import type { Note } from './notebook'
import type { StoredSession } from './session'
import { sample } from './sample'

interface Schema extends DBSchema {
  notes: { key: string; value: Note }
  meta: { key: string; value: StoredSession }
}

export async function openStore() {
  const db = await openDB<Schema>('folio:' + import.meta.env.BASE_URL, 1, {
    upgrade(db) {
      db.createObjectStore('notes', { keyPath: 'path' })
      db.createObjectStore('meta')
    },
  })
  const all = await db.getAll('notes')
  const notes = new Map(all.map((n) => [n.path, n]))
  if (!all.length) {
    const note = { path: 'Gaussian integral.md', text: sample, cursor: 0, example: true }
    notes.set(note.path, note)
    await db.put('notes', note)
  }
  return {
    db,
    notes,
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
      await tx.done
    },
  }
}
export type Store = Awaited<ReturnType<typeof openStore>>
