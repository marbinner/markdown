import type { Comment } from './comments'
import { commentStore } from './commentStore'
import { steady } from './connection'
import { persistence, resume, type Snapshot, type Pending, type Recovery } from './persistence'
import { openDB, type DBSchema } from 'idb'
import { discardHandoffs, handOff } from './unload'
import { forgetProblems } from '../core/problems'
import type { Moves } from './moves'
import { visible, type Note } from './notebook'
import { settings } from '../core/config'
import type { Known } from '../sync/extras'
import type { Encrypted, StoredSession } from '../sync/session'
import type { Edit, Entry } from '../agent/notebook'
import { recordings } from './recordings'
import { sample } from './sample'

interface Schema extends DBSchema {
  applied: { key: string; value: number }
  pending: { key: string; value: Pending }
  recovery: { key: number; value: Snapshot }
  chat: { key: number; value: Entry }
  notes: { key: string; value: Note }
  meta: {
    key: 'session' | 'setup' | 'recent' | 'openrouter' | `comments:${string}` | `extra:${string}`
    value: StoredSession | string[] | Encrypted | Comment[] | Known
  }
}

const dbName = 'folio:' + import.meta.env.BASE_URL
// Notify the read-only trace window after a commit. Note contents and
// credentials never travel on this channel.
export const traceChannel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel(dbName + ':trace') : undefined
const connect = () =>
  openDB<Schema>(dbName, 3, {
    upgrade(db, old) {
      db.createObjectStore('applied')
      db.createObjectStore('pending')
      db.createObjectStore('recovery', { autoIncrement: true })
      if (old >= 2) return
      db.createObjectStore('chat', { autoIncrement: true })
      if (old >= 1) return
      db.createObjectStore('notes', { keyPath: 'path' })
      db.createObjectStore('meta')
    },
  })

export const openDatabase = () => steady(connect)

export async function openStore() {
  const db = await openDatabase()
  const { complete: restored, rescued } = await resume(db)
  const initial = db.transaction(['notes', 'meta'], 'readwrite')
  const all = await initial.objectStore('notes').getAll()
  const history = await initial.objectStore('meta').get('recent')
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
    const note = { path: 'Gaussian integral.md', text: sample(settings.vim), cursor: 0, example: true }
    notes.set(note.path, note)
    await initial.objectStore('notes').put(note)
  }
  await initial.done
  const { writeBatch, refresh, watch, writer, outstanding } = persistence(db, notes)
  const comments = await commentStore(db, notes)
  const voices = recordings(dbName + ':recordings')
  let opening = 0
  return {
    db,
    /** Whether changes that an earlier page could not save are here now. */
    restored,
    /** Notes with words that only the recovery list has. */
    rescued,
    watch,
    /** Take over what other windows have saved, without waiting for their message. */
    refresh: () => refresh([...notes.values()].flatMap(({ path, dirty }) => (dirty ? path : []))),
    notes,
    comments,
    recordings: voices,
    recent,
    agentBusy: false,
    clearing: false,
    failed: new Map<string, Note>(),
    /** The last texts of notes that were deleted or replaced while saving failed. */
    drafts: new Map<string, string>(),
    failedEdit: undefined as Edit | undefined,
    get needsRetry() {
      return this.failed.size > 0 || !!this.failedEdit
    },
    // Call last, when the page is about to go away.
    leave() {
      if (this.clearing) return
      handOff(db.name, writer, { ...outstanding(), recent: opening ? recent : undefined })
    },
    async clearChat() {
      await db.clear('chat')
      this.failedEdit = undefined
    },
    async clear() {
      this.clearing = true
      try {
        const locks = await navigator.locks?.query()
        if ((locks?.held?.filter((lock) => lock.name === dbName).length ?? 0) > 1)
          throw new Error('Close other notebook windows before clearing this device.')
        const tx = db.transaction(
          ['notes', 'meta', 'chat', 'recovery', 'pending', 'applied'],
          'readwrite',
        )
        await Promise.all([
          tx.objectStore('notes').clear(),
          tx.objectStore('recovery').clear(),
          tx.objectStore('pending').clear(),
          tx.objectStore('applied').clear(),
          tx.objectStore('meta').clear(),
          tx.objectStore('chat').clear(),
          tx.done,
        ])
        await voices.clear()
        discardHandoffs(db.name)
        forgetProblems()
        traceChannel?.postMessage('clear')
      } catch (error) {
        this.clearing = false
        throw error
      }
      try {
        localStorage.removeItem('lastNote')
        localStorage.removeItem(dbName + 'folders') // Names from the file sidebar
        localStorage.removeItem(dbName + 'message') // One that nobody has sent yet
        localStorage.removeItem(dbName + 'stream-written') // How its lines start
      } catch {
        // A blocked store cannot undo a committed database clear.
      }
      // What other apps have shared and nobody has taken yet. See ui/shared.ts.
      indexedDB.deleteDatabase('folio-shared:' + import.meta.env.BASE_URL)
    },
    async opened(path: string) {
      const other = recent.filter((p) => p !== path && visible(notes.get(p)))
      recent.splice(0, recent.length, path, ...other.slice(0, 99))
      opening++
      try {
        await db.sure(async () => {
          const tx = db.transaction('meta', 'readwrite')
          const request = tx.store.put(recent, 'recent')
          tx.commit?.()
          await Promise.all([request, tx.done])
        })
      } finally {
        opening--
      }
    },
    async apply(...changes: Note[]) {
      await this.save(changes)
    },
    /** Save notes that moved, and those where only link addresses changed. */
    async move(changes: Note[], moves: Moves, relinked: string[]) {
      const saving = this.save(changes, { moved: [...moves], relinked })
      void comments.move(moves)
      await saving
    },
    /** Save an import. The recovery list keeps every text that it replaces. */
    async import(changes: Note[]) {
      await this.save(changes, { archive: true })
    },
    async save(changes: Note[], recovery?: Recovery) {
      // An agent edit is visible immediately. If its transaction failed,
      // retry the undo record with every affected file, using any newer text.
      const retry = this.failedEdit
      if (!retry) return this.write(undefined, changes, recovery)
      this.failedEdit = undefined
      const batch = new Map(changes.map((note) => [note.path, note]))
      for (const [path, original] of this.failed)
        if (!batch.has(path)) batch.set(path, notes.get(path) ?? original)
      await this.commit(retry, ...batch.values())
      traceChannel?.postMessage('append')
    },
    async commit(entry: Edit | undefined, ...changes: Note[]) {
      await this.write(entry, changes)
    },
    async write(entry: Edit | undefined, changes: Note[], recovery?: Recovery) {
      // Update the in-memory notebook synchronously. A failed transaction
      // stays visible until every affected path has been successfully saved.
      for (const note of changes) {
        const { deleted, text } = this.failed.get(note.path) ?? {}
        if (text && text !== note.text && (deleted || recovery?.archive))
          this.drafts.set(note.path, text)
        if (note.deleted && !note.dirty) notes.delete(note.path)
        else notes.set(note.path, note)
      }
      const drafts = [...this.drafts]
      try {
        await db.sure(() =>
          writeBatch(entry, changes, drafts.length ? { ...recovery, drafts } : recovery),
        )
        for (const [path, text] of drafts) if (this.drafts.get(path) === text) this.drafts.delete(path)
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
