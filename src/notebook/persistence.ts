import { editorEvents } from '../core/events'
import { logProblem } from '../core/problems'
import { availableName, visible, type Note } from './notebook'
import type { Change, Undo } from '../agent/notebook'
import type { openDatabase } from './store'
import { expired, needsCopy, onGitHub, type Kept } from './retention'
import { handedOff } from './unload'

export type Snapshot = { path: string; text: string; time: number; deleted: boolean }
/** Which replaced texts to keep, other than by the usual rules. */
export type Recovery = {
  /** Old and new paths of notes that moved. Their text lives on under the new one. */
  moved?: [from: string, to: string][]
  /** Notes where a move changed only link addresses. */
  relinked?: string[]
  /** Keep every text, since an import replaced it. */
  archive?: boolean
}
export type Pending = Recovery & {
  entry?: Change | Undo
  notes: Note[]
  before: (Note | undefined)[]
}
// None of these lose text. What another window wrote shows after the next save.
const failed = (error: unknown) => logProblem('Local storage failed', error)
type Moved = NonNullable<Recovery['moved']>
type Database = Awaited<ReturnType<typeof openDatabase>>

// Cursor movement is local to each editor. A delayed cursor save must never
// replace text or sync metadata written by a different editor.
function same(a?: Note, b?: Note) {
  return (
    a?.text === b?.text &&
    a?.base === b?.base &&
    a?.sent?.join() === b?.sent?.join() &&
    !!a?.dirty === !!b?.dirty &&
    !!a?.deleted === !!b?.deleted &&
    !!a?.conflict === !!b?.conflict &&
    !!a?.example === !!b?.example
  )
}
function put(map: Map<string, Note>, path: string, note?: Note) {
  if (!note || (note.deleted && !note.dirty)) map.delete(path)
  else map.set(path, note)
}

export function persistence(db: Database, notes: Map<string, Note>) {
  const saved = new Map([...notes].map(([path, n]) => [path, { ...n }]))
  const checkpoints = new Map<string, number>()
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(db.name + ':notes') : undefined
  let changed: ((paths: string[], moved: Moved) => void) | undefined
  const latest = new Map<string, Note>()
  const unconfirmed = new Map<string, Pending>()
  // Saves that failed. If the page closes before they work, the next page tries.
  const unsaved = new Map<string, Pending>()
  // Journal entries of failed saves. The next page would repeat those that stay.
  const discarded = new Set<string>()
  async function clearDiscarded() {
    for (const key of discarded) {
      await db.delete('pending', key)
      discarded.delete(key)
    }
  }
  // Only paths travel on this channel. Re-read the published version and
  // leave unsaved local drafts for the atomic comparison in writeBatch.
  async function refresh(paths: string[], moved: Moved = []) {
    if (!paths.length) return
    const tx = db.transaction('notes')
    const records = await Promise.all(paths.map((path) => tx.store.get(path)))
    const updates: string[] = []
    paths.forEach((path, i) => {
      const local = notes.get(path)
      const before = saved.get(path)
      const next = records[i]
      if (latest.has(path) || !same(local, before) || same(before, next)) return
      put(saved, path, next)
      put(notes, path, next && { ...next, cursor: local?.cursor ?? next.cursor })
      updates.push(path)
    })
    if (updates.length) changed?.(updates, moved)
    for (const path of updates) {
      const note = notes.get(path)
      const deleted = !note || !!note.deleted
      editorEvents.publish({ type: 'note.persisted', path, dirty: !!note?.dirty, deleted })
    }
  }
  channel?.addEventListener('message', ({ data }) => {
    const { paths, moved } = Array.isArray(data) ? { paths: data } : data
    void refresh(paths, moved).catch(failed)
  })

  // Queue a durable intent without waiting for any reads. A navigation can
  // interrupt the comparison transaction even after beforeunload has fired.
  // Commit the receipt alongside the note. Keep the journal independent
  // so a read/compare/write cannot hold up the next unload-time save.
  const writer = crypto.getRandomValues(new Uint32Array(2)).join('-')
  let sequence = 0
  async function writeBatch(entry: Change | Undo | undefined, changes: Note[], recovery?: Recovery) {
    const batch = changes.map((n) => ({ ...n }))
    const intent = {
      entry,
      notes: batch,
      before: batch.map((n) => latest.get(n.path) ?? saved.get(n.path)),
      ...recovery,
    }
    const key = Date.now() + '-' + writer + '-' + String(++sequence).padStart(12, '0')
    const before = (note: Note) => intent.before[batch.indexOf(note)]
    // What the next save finds on the disk is no longer this text on its way.
    // If this one failed, an earlier one may still be under way.
    function settle(worked: boolean) {
      unconfirmed.delete(key)
      for (const [i, note] of batch.entries()) {
        if (latest.get(note.path) !== note) continue
        const earlier = intent.before[i]
        if (!worked && earlier && underWay(earlier)) latest.set(note.path, earlier)
        else latest.delete(note.path)
      }
    }
    unconfirmed.set(key, intent)
    for (const note of batch) latest.set(note.path, note)
    // This batch has newer text than an earlier one that failed.
    const paths = new Set(batch.map(({ path }) => path))
    for (const [key, old] of unsaved) keepUnsaved(key, old, ({ path }) => !paths.has(path))
    try {
      const journal = db.transaction('pending', 'readwrite')
      const request = journal.store.add(intent, key)
      journal.commit?.()
      const [, , { savedNow, published, refreshAfter }] = await Promise.all([
        request,
        journal.done,
        applyBatch(db, key, intent, checkpoints),
      ])
      void db
        .delete('pending', key)
        .then(() => db.delete('applied', key))
        .then(clearDiscarded)
        .catch(failed)
      for (const note of savedNow) put(saved, note.path, note)
      settle(true)
      for (const note of savedNow) {
        const local = notes.get(note.path)
        if (local && changes.includes(local)) {
          local.base = note.base
          local.sent = note.sent
          if (note.conflict) local.conflict = note.conflict
          if (local.text === note.text) local.dirty = note.dirty
        }
      }
      if (published.length) {
        const { moved } = intent
        channel?.postMessage(moved ? { paths: published, moved } : published)
        const changed = new Set(published)
        for (const { path, dirty, deleted } of savedNow)
          if (changed.has(path))
            editorEvents.publish({ type: 'note.persisted', path, dirty: !!dirty, deleted: !!deleted })
      }
      if (refreshAfter.length) void refresh(refreshAfter).catch(failed)
    } catch (error) {
      keepUnsaved(key, intent, (note) => latest.get(note.path) === note)
      // Saves that are on their way must not expect this text on the disk.
      for (const later of unconfirmed.values())
        later.before = later.before.map((note) => (note && batch.includes(note) ? before(note) : note))
      settle(false)
      discarded.add(key)
      await clearDiscarded().catch(() => {}) // Tried again after the next save.
      throw error
    }
  }
  const underWay = (note: Note) => [...unconfirmed.values()].some(({ notes }) => notes.includes(note))
  function keepUnsaved(key: string, intent: Pending, needed: (note: Note) => boolean) {
    const notes = intent.notes.filter(needed)
    const before = intent.before.filter((_, i) => needed(intent.notes[i]))
    if (notes.length) unsaved.set(key, { ...intent, notes, before })
    else unsaved.delete(key)
  }
  return {
    writeBatch,
    writer,
    /** What the next page has to finish if this one closes now. */
    outstanding: () => ({ intents: [...unsaved, ...unconfirmed], discarded: [...discarded] }),
    watch(fn: (paths: string[], moved: Moved) => void) {
      changed = fn
    },
  }
}

// What each recovery snapshot holds, without keeping its text in memory.
const snapshots = new Map<number, Kept>()

async function applyBatch(
  db: Database,
  key: string,
  intent: Pending,
  checkpoints: Map<string, number>,
  replay = false,
) {
  const { notes: batch, entry } = intent
  const stores: ('notes' | 'chat' | 'recovery' | 'applied' | 'pending')[] = [
    'notes',
    'recovery',
    'applied',
  ]
  if (entry) stores.push('chat')
  if (replay) stores.push('pending')
  const tx = db.transaction(stores, 'readwrite')
  const files = tx.objectStore('notes')
  const recovery = tx.objectStore('recovery')
  const savedNow: Note[] = []
  const refreshAfter: string[] = []
  const published: string[] = []
  const now = Date.now()
  const checked: string[] = []
  const safe = new Set([...(intent.moved ?? []).map(([from]) => from), ...(intent.relinked ?? [])])
  // Settling a conflict removes the copy that carries its mark.
  const settled = intent.archive || batch.some((note) => note.deleted && note.conflict)
  let archived = false
  try {
    const applied = tx.objectStore('applied')
    if (replay) {
      const pending = tx.objectStore('pending')
      const outstanding = await pending.count(key)
      await pending.delete(key)
      if (!outstanding || (await applied.count(key))) {
        await applied.delete(key)
        await tx.done
        return { savedNow, published, refreshAfter }
      }
    }
    if (entry) await tx.objectStore('chat').add(entry)
    for (const [i, note] of batch.entries()) {
      const { path } = note
      const disk = await files.get(path)
      const prior = intent.before[i]
      if (!same(prior, disk)) {
        if (same(note, prior)) {
          refreshAfter.push(path)
          continue
        }
        // Two independent edits of the same original. Preserve the other
        // writer's text under an unused name in this very transaction.
        if (
          visible(disk)?.text !== visible(prior)?.text &&
          visible(disk)?.text !== visible(note)?.text
        ) {
          if (disk && !disk.deleted) {
            const used = new Set([...(await files.getAllKeys()), ...batch.map((n) => n.path)])
            const copy = availableName(path, used, 'local conflict')
            await files.put({
              path: copy,
              text: disk.text,
              cursor: disk.cursor,
              dirty: true,
              conflict: 'window',
            })
            published.push(copy)
            refreshAfter.push(copy)
          } else if (!note.deleted) note.conflict = true
        }
        if (note.base === prior?.base) {
          note.base = disk?.base
          note.sent ??= disk?.sent
          note.dirty = !!note.base || !note.deleted
        }
      }
      // Store a bounded recovery history in the same transaction as the
      // overwrite. Skip notes that moved and changed link addresses. Moving the
      // notes back reverses both, and the copies would only fill the list.
      // A deletion can hold text that was typed a moment ago and not saved yet.
      const before = note.deleted && note.text && !disk?.deleted ? note : visible(disk)
      if (before?.text && !safe.has(path)) {
        const age = now - (checkpoints.get(path) ?? 0)
        const deleted = !!note.deleted
        if (needsCopy(before, note, { age, agent: !!entry, settled })) {
          const { text } = before
          const key = await recovery.add({ path, text, time: now, deleted })
          snapshots.set(key, { key, path, deleted, size: text.length })
          archived = true
          checked.push(path)
        } else if (onGitHub(before)) checked.push(path)
      }
      if (note.deleted && !note.dirty) await files.delete(path)
      else await files.put(note)
      savedNow.push(note)
      if (!same(disk, note)) published.push(path)
    }
    if (archived) {
      const kept: Kept[] = []
      for (const key of await recovery.getAllKeys()) {
        // Snapshots never change. Read an older one once to learn what it is.
        let known = snapshots.get(key)
        if (!known) {
          const { path, deleted, text } = (await recovery.get(key))!
          known = { key, path, deleted, size: text.length }
          snapshots.set(key, known)
        }
        kept.push(known)
      }
      for (const key of expired(kept)) {
        await recovery.delete(key)
        snapshots.delete(key)
      }
    }
    if (!replay) await applied.put(now, key)
    await tx.done
    for (const path of checked) checkpoints.set(path, now)
    return { savedNow, published, refreshAfter }
  } catch (error) {
    // An aborted transaction gives its snapshot keys back to be used again.
    snapshots.clear()
    try {
      tx.abort()
    } catch {
      /* already aborted */
    }
    await tx.done.catch(() => {})
    throw error
  }
}

/**
 * Finish interrupted transactions before reading the initial notebook. Tells
 * whether that worked. What could not be saved waits for the next start, since
 * a full device must not keep the notebook from opening.
 */
export async function resume(db: Database) {
  let complete = true
  function postpone(error: unknown) {
    logProblem('Unsaved changes could not be restored', error)
    complete = false
  }
  for (const { handoff, done } of handedOff(db.name)) {
    const tx = db.transaction(['pending', 'applied', 'meta'], 'readwrite')
    const pending = tx.objectStore('pending')
    try {
      for (const key of handoff.discarded ?? []) await pending.delete(key)
      // Skip whatever IndexedDB managed to commit after all.
      for (const [key, intent] of handoff.intents)
        if (!(await tx.objectStore('applied').count(key))) await pending.put(intent, key)
      if (handoff.recent) await tx.objectStore('meta').put(handoff.recent, 'recent')
      await tx.done
      done()
    } catch (error) {
      await tx.done.catch(() => {})
      postpone(error)
    }
  }
  // Drop orphan receipts from a window closed during journal cleanup.
  const cleanup = db.transaction(['pending', 'applied'], 'readwrite')
  const active = new Set(await cleanup.objectStore('pending').getAllKeys())
  for (const key of await cleanup.objectStore('applied').getAllKeys())
    if (!active.has(key)) await cleanup.objectStore('applied').delete(key)
  await cleanup.done
  const keys = [...active]
  const channel =
    keys.length && typeof BroadcastChannel === 'function'
      ? new BroadcastChannel(db.name + ':notes')
      : undefined
  try {
    for (const key of keys) {
      const intent = await db.get('pending', key)
      if (!intent) continue
      try {
        const { published } = await applyBatch(db, key, intent, new Map(), true)
        if (published.length) channel?.postMessage(published)
      } catch (error) {
        postpone(error)
      }
    }
  } finally {
    channel?.close()
  }
  return complete
}
