import type { ChangeDesc, Text } from '@codemirror/state'
import { editorEvents } from '../core/events'
import { logProblem } from '../core/problems'
import { commentAt, commentKinds, follow, isComment, place, type Comment } from './comments'
import type { Moves } from './moves'
import { lineFeeds, visible, type Note } from './notebook'
import type { openDatabase } from './store'
import { keep, kept } from './unload'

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

// Versions of the app that would still show a dismissed comment do not know these kinds.
const outdated = 'dismissed '
const kindOf = (kind: unknown) =>
  commentKinds.find((name) => kind === outdated + name) ?? (kind as Comment['kind'])

/** How many dismissed comments a note remembers. */
const remembered = 40
const latest = (list: Comment[]) =>
  list
    .filter(({ dismissed }) => dismissed)
    .sort((a, b) => b.dismissed! - a.dismissed!)
    .slice(0, remembered)
function dismiss(list: Comment[], ids: readonly string[], now: number) {
  const all = list.map((comment) =>
    ids.includes(comment.id) ? { ...comment, dismissed: now } : comment,
  )
  const kept = latest(all)
  return all.filter((comment) => !comment.dismissed || kept.includes(comment))
}

/** What an edit has done to the comments on a note. */
type Difference = { path: string; news: Comment[]; removed: string[] }
function difference(path: string, before: Comment[], after: Comment[]): Difference {
  const removed = before.filter(({ id }) => !after.some((comment) => comment.id === id))
  return {
    path,
    news: after.filter((comment) => !before.includes(comment)),
    removed: removed.map(({ id }) => id),
  }
}

/** The comments on every note. They end with their note. */
export async function commentStore(db: Database, notes: ReadonlyMap<string, Note>) {
  const lists = new Map<string, Comment[]>()
  /** Notes where comments moved along with the text and that is not saved yet. */
  const shifted = new Set<string>()
  const listeners = new Set<Listener>()
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(db.name + ':comments') : undefined

  /** The comment whose card is open. */
  let front: string | undefined

  const all = (path: string) => lists.get(path) ?? []
  const same = (path: string, { id }: Comment) => all(path).find((comment) => comment.id === id)
  function set(path: string, list: Comment[]) {
    if (list.length) lists.set(path, list)
    else lists.delete(path)
  }
  function tell(path: string, open?: string) {
    for (const listener of [...listeners]) listener(path, open)
  }
  /** Whether a comment is exactly where it says. */
  function exact(path: string, comment: Comment) {
    const [{ from, passage, before, after, lost }] = placed(path, [comment])
    return (
      !lost &&
      from === comment.from &&
      passage === comment.passage &&
      before === comment.before &&
      after === comment.after
    )
  }
  /** Another version of a comment, with the place that it has in this window. */
  function here(path: string, comment: Comment): Comment {
    const mine = same(path, comment)
    if (mine?.quote !== comment.quote) return comment
    const { from, passage, before, after, lost } = mine
    return { ...comment, from, passage, before, after, lost }
  }
  const placed = (path: string, list: Comment[]) => {
    const text = lineFeeds(visible(notes.get(path))?.text ?? '')
    return list.map((comment) => place(comment, text))
  }
  const settle = (path: string) => set(path, placed(path, all(path)))

  /** Only change what an edit is about, since another window may have saved more. */
  async function save(path: string, edit: Edit) {
    const write = async () => {
      const { store, done } = db.transaction('meta', 'readwrite')
      const list = edit(parse(await store.get(keyOf(path))))
      if (list.length) await store.put(list, keyOf(path))
      else await store.delete(keyOf(path))
      await done
    }
    await db.sure(write).catch(failed)
  }
  /** Those who only need to know that something has changed in this window. */
  const observers = new Set<() => void>()
  async function change(path: string, edit: Edit) {
    const before = all(path)
    set(path, edit(before))
    // Saving takes two steps, and the page can close between them.
    const saved = keep(db.name, difference(path, before, all(path)))
    tell(path)
    for (const observer of observers) observer()
    await save(path, edit)
    saved()
    channel?.postMessage(path)
  }
  /** Save what an earlier page could not. */
  async function finish() {
    for (const { value, done } of kept(db.name)) {
      const { path, news, removed } = value as Difference
      const list = parse(news)
      const ids = [...removed, ...list.map(({ id }) => id)]
      await save(path, (saved) => [...without(saved, ids), ...list])
      done()
      channel?.postMessage(path)
    }
  }
  /** Comments from another window, which may be ahead of the text in this one. */
  async function refresh(path: string) {
    const saved = parse(await db.get('meta', keyOf(path)))
    set(
      path,
      // This window may just have moved some of them.
      shifted.has(path) ? saved.map((comment) => here(path, comment)) : saved,
    )
    settle(path)
    tell(path)
  }
  /** The agent may still say the same about other words, so it has to know what was dismissed. */
  const gone = ({ lost, dismissed }: Comment) => lost && !dismissed
  async function load() {
    await finish()
    const keys = await db.getAllKeys('meta', IDBKeyRange.bound(prefix, prefix + '\uffff'))
    for (const key of keys) {
      const path = key.slice(prefix.length)
      const saved = parse(await db.get('meta', key))
      const known = !!visible(notes.get(path))
      const list = placed(path, saved)
      // Those that someone dismissed end with their note, too.
      const over = (comment: Comment) => gone(comment) || !known
      set(
        path,
        list.filter((comment) => !over(comment)),
      )
      // Nobody can take back the edits of an earlier visit, so what is lost stays lost.
      const lost = list.filter(over).map(({ id }) => id)
      if (lost.length || !list.length) void save(path, (list) => without(list, lost))
    }
  }

  function add(path: string, ...comments: Comment[]) {
    const ids = comments.map(({ id }) => id)
    // A version from before may have another place.
    const added = placed(
      path,
      comments.map((comment) => (exact(path, comment) ? comment : here(path, comment))),
    )
    return change(path, (list) => [...without(list, ids), ...added])
  }
  /** Change every note that has one of these comments. */
  function changeAll(ids: string[], edit: Edit) {
    const paths = [...lists.keys()].filter((path) => all(path).some(({ id }) => ids.includes(id)))
    return Promise.all(paths.map((path) => change(path, edit)))
  }
  /** Those that people see, in the order of the text. */
  const of = (path: string) =>
    all(path)
      .filter(({ lost, dismissed }) => !lost && !dismissed)
      .sort((a, b) => a.from - b.from)

  channel?.addEventListener('message', ({ data }) => {
    void refresh(data).catch((error) => logProblem('Comments could not be read', error))
  })
  editorEvents.on('note.persisted', ({ path }) => {
    if (!shifted.delete(path)) return
    void save(path, (list) => list.map((comment) => here(path, comment))).then(() =>
      channel?.postMessage(path),
    )
  })
  await load().catch((error) => logProblem('Comments could not be read', error))

  return {
    of,
    /** The one that someone has in front of them: on the open card, or else at the cursor. */
    at: (path: string, offset: number) =>
      of(path).find(({ id }) => id === front) ?? commentAt(of(path), offset),
    /** Tell which card is open. */
    face(id?: string) {
      if (id === front) return
      front = id
      editorEvents.publish({ type: 'comment.opened', id })
    },
    /** Those that someone dismissed, the latest first. Their passage may be gone. */
    dismissed: (path: string) => latest(all(path)),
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
    /** New comments, or other versions of those with the same id. */
    add,
    remove: (...ids: string[]) => changeAll(ids, (list) => without(list, ids)),
    /** Take comments away because someone does not want them. `add` brings them back. */
    dismiss(...ids: string[]) {
      const now = Date.now()
      return changeAll(ids, (list) => dismiss(list, ids, now))
    },
    /** The notes got other names. */
    async move(moves: Moves) {
      const moved = [...moves].filter(([from]) => lists.has(from))
      if (!moved.length) return
      const found = moved.map(([from, to]) => [from, to, all(from)] as const)
      for (const [from, to, list] of found) {
        lists.set(to, list)
        lists.delete(from)
      }
      const write = async () => {
        const tx = db.transaction('meta', 'readwrite')
        for (const [from, to, list] of found) {
          void tx.store.put(list, keyOf(to))
          void tx.store.delete(keyOf(from))
        }
        // The page can close right after this.
        tx.commit?.()
        await tx.done
      }
      const saving = db.sure(write).catch(failed)
      for (const path of moved.flat()) tell(path)
      await saving
      for (const path of moved.flat()) channel?.postMessage(path)
    },
    /** All comments by id, for the backup. Those of a note that just moved away stay in it. */
    everything(): Record<string, unknown> {
      const entries = [...lists].flatMap(([path, list]) =>
        list
          .filter((comment) => !gone(comment) || !visible(notes.get(path)))
          .map(({ id, text, replacement, quote, passage, from, before, after, dismissed, ...rest }) => {
            const kind = (dismissed ? outdated : '') + rest.kind
            return [
              id,
              { path, kind, text, replacement, quote, passage, from, before, after, dismissed },
            ]
          }),
      )
      return Object.fromEntries(entries)
    },
    /** Replace all comments with those of a backup. */
    async take(values: Record<string, unknown>) {
      const found = new Map<string, Comment[]>()
      for (const [id, value] of Object.entries(values)) {
        const { path, kind, ...rest } = (value ?? {}) as { path?: unknown; kind?: unknown }
        const comment = { ...rest, kind: kindOf(kind), id, lost: false }
        if (typeof path === 'string' && isComment(comment))
          found.set(path, [...(found.get(path) ?? []), comment])
      }
      for (const path of new Set([...lists.keys(), ...found.keys()])) {
        const next = placed(path, found.get(path) ?? [])
        // An undo can still bring these back.
        const lost = all(path).filter(({ id, lost }) => lost && !next.some((other) => other.id === id))
        const list = [...next, ...lost]
        if (JSON.stringify(list) === JSON.stringify(all(path))) continue
        set(path, list)
        tell(path)
        await save(path, () => list)
        channel?.postMessage(path)
      }
    },
    /** Hear when someone adds or removes a comment. */
    onChange(listener: () => void) {
      observers.add(listener)
    },
    /** The note with a comment, as long as people see it there. */
    noteOf: (id: string) =>
      [...lists.keys()].find((path) => of(path).some((comment) => comment.id === id)),
    /** A comment and its note, also if people do not see it any more. */
    find(id: string) {
      for (const [path, list] of lists) {
        const comment = list.find((comment) => comment.id === id)
        if (comment) return { path, comment }
      }
      return undefined
    },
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
