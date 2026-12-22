import type { ChangeDesc, Text } from '@codemirror/state'
import { editorEvents } from '../core/events'
import { logProblem } from '../core/problems'
import { follow, isComment, place, type Comment } from './comments'
import type { Moves } from './moves'
import { lineFeeds, visible, type Note } from './notebook'
import type { openDatabase } from './store'

type Database = Awaited<ReturnType<typeof openDatabase>>
type Edit = (list: Comment[]) => Comment[]
/** Gets the note whose comments changed, or the comment to open. */
type Listener = (path: string, open?: string) => void

const prefix = 'comments:'
const keyOf = (path: string) => `${prefix}${path}` as const
const parse = (saved: unknown) => (Array.isArray(saved) ? saved.filter(isComment) : [])
// Notes are more important. They must open and save without comments, too.
const failed = (error: unknown) => logProblem('Comments could not be saved', error)
const without = (list: Comment[], ids: readonly string[]) => list.filter(({ id }) => !ids.includes(id))

/** The comments on every note. They stay in this browser and end with their note. */
export async function commentStore(db: Database, notes: ReadonlyMap<string, Note>) {
  const lists = new Map<string, Comment[]>()
  /** Notes where comments moved along with the text and that is not saved yet. */
  const shifted = new Set<string>()
  const listeners = new Set<Listener>()
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(db.name + ':comments') : undefined

  const all = (path: string) => lists.get(path) ?? []
  function set(path: string, list: Comment[]) {
    if (list.length) lists.set(path, list)
    else lists.delete(path)
  }
  function tell(path: string, open?: string) {
    for (const listener of [...listeners]) listener(path, open)
  }
  const placed = (path: string, list: Comment[]) => {
    const text = lineFeeds(visible(notes.get(path))?.text ?? '')
    return list.map((comment) => place(comment, text))
  }
  const settle = (path: string) => set(path, placed(path, all(path)))

  /** Only change what an edit is about, since another window may have saved more. */
  async function save(path: string, edit: Edit) {
    try {
      const { store, done } = db.transaction('meta', 'readwrite')
      const list = edit(parse(await store.get(keyOf(path))))
      if (list.length) await store.put(list, keyOf(path))
      else await store.delete(keyOf(path))
      await done
    } catch (error) {
      failed(error)
    }
  }
  async function change(path: string, edit: Edit) {
    set(path, edit(all(path)))
    tell(path)
    await save(path, edit)
    channel?.postMessage(path)
  }
  /** Comments from another window, which may be ahead of the text in this one. */
  async function refresh(path: string) {
    const saved = parse(await db.get('meta', keyOf(path)))
    set(
      path,
      saved.map((comment) => all(path).find(({ id }) => id === comment.id) ?? comment),
    )
    settle(path)
    tell(path)
  }
  async function load() {
    const keys = await db.getAllKeys('meta', IDBKeyRange.bound(prefix, prefix + '\uffff'))
    for (const key of keys) {
      const path = key.slice(prefix.length)
      const saved = parse(await db.get('meta', key))
      const list = placed(path, saved)
      set(
        path,
        list.filter(({ lost }) => !lost),
      )
      // Nobody can take back the edits of an earlier visit, so what is lost stays lost.
      const lost = list.flatMap(({ id, lost }) => (lost ? id : []))
      if (lost.length || !list.length) void save(path, (list) => without(list, lost))
    }
  }

  function add(path: string, ...comments: Comment[]) {
    const ids = comments.map(({ id }) => id)
    const added = placed(path, comments)
    return change(path, (list) => [...without(list, ids), ...added])
  }
  function remove(...ids: string[]) {
    const paths = [...lists.keys()].filter((path) => all(path).some(({ id }) => ids.includes(id)))
    return Promise.all(paths.map((path) => change(path, (list) => without(list, ids))))
  }

  channel?.addEventListener('message', ({ data }) => {
    void refresh(data).catch((error) => logProblem('Comments could not be read', error))
  })
  editorEvents.on('note.persisted', ({ path }) => {
    if (!shifted.delete(path)) return
    void save(path, (list) =>
      list.map((comment) => all(path).find(({ id }) => id === comment.id) ?? comment),
    )
  })
  await load().catch((error) => logProblem('Comments could not be read', error))

  return {
    /** Those whose passage is there, in the order of the text. */
    of: (path: string) =>
      all(path)
        .filter(({ lost }) => !lost)
        .sort((a, b) => a.from - b.from),
    /** Look for the passages again, after the note has changed without `follow`. */
    settle,
    /** Move the comments along with an edit of the text. Tells whether there are any. */
    follow(path: string, changes: ChangeDesc, doc: Text) {
      if (!lists.has(path)) return false
      set(
        path,
        all(path).map((comment) => follow(comment, changes, doc)),
      )
      shifted.add(path)
      return true
    },
    add,
    remove,
    /** The notes got other names. */
    async move(moves: Moves) {
      const moved = [...moves].filter(([from]) => lists.has(from))
      if (!moved.length) return
      const tx = db.transaction('meta', 'readwrite')
      for (const [from, to] of moved) {
        const list = all(from)
        void tx.store.put(list, keyOf(to))
        void tx.store.delete(keyOf(from))
        lists.set(to, list)
        lists.delete(from)
      }
      // The page can close right after this.
      tx.commit?.()
      for (const path of moved.flat()) tell(path)
      await tx.done.catch(failed)
      for (const path of moved.flat()) channel?.postMessage(path)
    },
    /** Whether a comment is there and has its passage. */
    has: (id: string) =>
      [...lists.values()].flat().some((comment) => comment.id === id && !comment.lost),
    /** Open a comment on the note that is open. */
    open: tell,
    /** Hear of comments that are new or gone, also from other windows. */
    watch(listener: Listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Whether something shows them. */
    get shown() {
      return listeners.size > 0
    },
  }
}
export type CommentStore = Awaited<ReturnType<typeof commentStore>>
