import { combinerOf } from '../notebook/archive.ts'
import { merge } from '../notebook/merge.ts'
import { availableName, type Note } from '../notebook/notebook.ts'

// Bring the notebook and the repository together. Timing, retries and sign-in
// live in sync.ts, and requests in github.ts.

export function pending(notes: Map<string, Note>) {
  // Save destinations before processing the source deletion of a rename.
  return Array.from(notes.values())
    .filter((n) => n.dirty)
    .sort((a, b) => Number(!!a.deleted) - Number(!!b.deleted))
}

/** The names that a moved note had on GitHub, the latest first. */
function* formerNames(notes: ReadonlyMap<string, Note>, { replaces }: Note) {
  const seen = new Set<string>()
  // Moved twice, the name in between may or may not have arrived.
  for (let old = replaces; old && !seen.has(old); old = notes.get(old)?.replaces) {
    seen.add(old)
    yield old
    // Another note has this name now, and its own story.
    if (!notes.get(old)?.deleted) return
  }
}

// What can go to GitHub by itself now. After a rename, the old file stays as it
// is until the new one has arrived, even if GitHub refuses it. Two notes that
// swapped their names cannot wait for each other.
export function uploads(notes: Map<string, Note>, skip: Pick<Set<string>, 'has'> = new Set()) {
  const queue = pending(notes)
  const needed = new Set<string>()
  for (const note of queue) {
    if (note.deleted) continue
    let circle = false
    for (let old = note.replaces, i = 0; old && !circle && i < queue.length; i++) {
      circle = old === note.path
      old = notes.get(old)?.replaces
    }
    if (!circle) for (const old of formerNames(notes, note)) needed.add(old)
  }
  return queue.filter((n) => !skip.has(n.path) && !needed.has(n.path))
}

// A problem with a single note. The rest of the notebook can still sync.
export class NoteError extends Error {}
export type Issues = Map<string, string>

export interface Remote {
  tree(): Promise<Map<string, string>>
  read(sha: string): Promise<string>
  write(note: Note): Promise<string | undefined>
  /** Save several files in one step, all or none of them. */
  commit?(notes: Note[]): Promise<(string | undefined)[]>
  /** How many files a step may have now. */
  readonly room?: number
  /** How the repository names its versions. */
  readonly hash?: Hash
  /** The latest commit, if there is one. */
  readonly latest?: string
  /** The version of a file in the last list. */
  listed?(path: string): string | undefined
  /** Which of these versions a file has had since a commit, the latest first. */
  arrived?(path: string, versions: string[], since: string): Promise<string | undefined>
}

// Git names each version after its content, so the editor can tell the name of
// an upload before sending it. New repositories can choose the longer names.
export type Hash = 'SHA-1' | 'SHA-256'
export async function blobId(text: string, hash: Hash = 'SHA-1') {
  if (!crypto.subtle) return undefined
  const content = new TextEncoder().encode(text)
  const header = new TextEncoder().encode('blob ' + content.length + '\0')
  const blob = new Uint8Array(header.length + content.length)
  blob.set(header)
  blob.set(content, header.length)
  const digest = new Uint8Array(await crypto.subtle.digest(hash, blob))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type Apply = (...changes: Note[]) => Promise<void>
const settled = { sent: undefined, since: undefined }
// Stands for a deletion among the versions that are on their way.
export const deletion = 'deleted'
// A deleted note with no base and no dirty flag can be forgotten. Its last text goes
// to the recovery list, since a full device may not have saved it before.
function removed(path: string, text = ''): Note {
  return { path, text, cursor: 0, deleted: true }
}

// The text that both versions started from, if GitHub still has it. A note from
// an old copy of the notebook has no base. If GitHub knows its exact text, it is
// an earlier version and not an edit.
async function ancestor(api: Remote, note: Note, copies = false) {
  try {
    const old = copies && !note.sent && !note.replaces
    const base = note.base ?? (old ? await blobId(note.text, api.hash) : undefined)
    return base && (await api.read(base))
  } catch (error) {
    if (!(error instanceof NoteError)) throw error
    return undefined
  }
}

const edited = (note: Note) => note.dirty && !note.deleted
/** Whether two texts differ in more than line ends and empty lines at the end. */
const differ = (one: string, other: string) =>
  one.replace(/\r\n?/g, '\n').trimEnd() !== other.replace(/\r\n?/g, '\n').trimEnd()

/** The latest entry of a note, if it still has the text from before a wait. */
function unchanged(notes: Map<string, Note>, { path, text, base, deleted }: Note) {
  const now = notes.get(path)
  return now && now.text === text && now.base === base && !!now.deleted === !!deleted ? now : undefined
}

// An upload without a reply may have arrived, and another device may have gone on
// from there. Then this version is the base, and not the one before.
async function findArrived(
  notes: Map<string, Note>,
  tree: Map<string, string>,
  api: Remote,
  apply: Apply,
) {
  for (const { path, sent, since } of [...notes.values()]) {
    if (!sent || !since || !api.arrived || sent.includes(tree.get(path) ?? deletion)) continue
    const id = await api.arrived(path, sent, since)
    if (!id) continue
    const text = id === deletion ? '' : await api.read(id)
    const now = notes.get(path)
    if (id === deletion) {
      if (now?.sent?.includes(id)) await apply(withoutFile(now))
      continue
    }
    if (now?.sent?.includes(id)) await apply({ ...now, ...taken(now, text), base: id })
  }
}

// Typed and taken back, or moved there and back. That is no edit.
async function forgetUnchanged(notes: Map<string, Note>, api: Remote, apply: Apply) {
  for (const note of [...notes.values()].map((note) => ({ ...note }))) {
    if (!edited(note) || !note.base || note.sent) continue
    if ((await blobId(note.text, api.hash)) !== note.base) continue
    const now = unchanged(notes, note)
    if (now && !now.sent) await apply({ ...now, dirty: false, replaces: undefined })
  }
}

/** What is left to do for a note once its deletion has arrived. It may be back. */
function withoutFile(note: Note): Note {
  return note.deleted
    ? removed(note.path, note.text)
    : { ...note, ...settled, base: undefined, dirty: true }
}

/** What is left to do for a note whose upload turns out to have arrived with this text. */
function taken(note: Note, text: string) {
  const dirty = !!note.deleted || note.text !== text
  return { ...settled, dirty, replaces: dirty ? note.replaces : undefined }
}

// Load a few items at once and hand them out in their original order. After an
// error, or when the caller stops, nothing new starts.
async function* ahead<T, R>(items: T[], load: (item: T) => Promise<R>, limit = 6) {
  const running: Promise<R>[] = []
  for (let next = 0; next < items.length || running.length;) {
    while (next < items.length && running.length < limit) {
      const result = load(items[next++])
      result.catch(() => {}) // Thrown below, when its turn comes.
      running.push(result)
    }
    yield await running.shift()!
  }
}

export class NotesMissing extends Error {
  readonly paths: string[]
  constructor(paths: string[]) {
    super('GitHub no longer has ' + paths.length + ' of your notes. Open the sync status to decide.')
    this.paths = paths
  }
}

// People delete a few notes on another device all the time. When all or most of
// the notebook is gone at once, the default branch may have changed or somebody
// made a mistake, so ask first. A note listed under another name only moved.
async function checkMissing(
  notes: Map<string, Note>,
  tree: Map<string, string>,
  api: Remote,
  agreed = new Set<string>(),
) {
  const listed = new Set(tree.values())
  const synced = [...notes.values()].filter((n) => n.base && !n.deleted)
  let gone = synced.filter((n) => !tree.has(n.path) && !listed.has(n.base!))
  const tooMany = () => {
    const all = gone.length > 1 && gone.length === synced.length
    const many = gone.length > Math.min(20, Math.max(4, synced.length / 2))
    return (all || many) && !gone.every(({ path }) => agreed.has(path))
  }
  if (!tooMany()) return
  // Another device may have moved them and changed them a little.
  const fresh = [...tree].filter(([path]) => !notes.has(path)).slice(0, 2 * gone.length)
  const read = ([, sha]: [string, string]) =>
    api.read(sha).catch((error) => {
      if (!(error instanceof NoteError)) throw error
      return ''
    })
  for await (const text of ahead(fresh, read)) {
    const words = wordsOf(text)
    gone = gone.filter((note) => !alike(wordsOf(note.text), words))
    if (!tooMany()) return
  }
  throw new NotesMissing(gone.map(({ path }) => path))
}
const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean)
/** Whether two texts have most of their words in common. */
function alike(one: string[], other: string[]) {
  const words = new Set(other)
  const shared = one.filter((word) => words.has(word)).length
  return shared > Math.max(one.length, other.length) / 2
}

// Return the notes that could not be read, whose local versions stay untouched,
// and the notes that now hold the edits of two devices.
type Options = {
  /** Notes that may be removed here even if there are many. */
  agreed?: Set<string>
  /** Told how many downloads are left. */
  left?: (count: number) => void
  /** Notes without a known version may be older copies of what is there. */
  copies?: boolean
}
export async function reconcile(
  notes: Map<string, Note>,
  api: Remote,
  apply: Apply,
  { agreed, left, copies }: Options = {},
) {
  const issues: Issues = new Map()
  const merged: string[] = []
  const tree = await api.tree()
  await checkMissing(notes, tree, api, agreed)
  await findArrived(notes, tree, api, apply)
  await forgetUnchanged(notes, api, apply)
  const used = new Set([...notes.keys(), ...tree.keys()])
  // Where each version was. It may now be under the old name of another note.
  const places = new Map([...notes.values()].map(({ path, base }) => [base, path]))
  function cameFromElsewhere(path: string, sha?: string) {
    const place = sha && places.get(sha)
    return !!place && place !== path && tree.get(place) !== sha
  }
  const changed = [...used].filter((path) => notes.get(path)?.base !== tree.get(path))
  const downloads = ahead(changed, async (path) => {
    const sha = tree.get(path)
    try {
      return { path, sha, text: sha ? await api.read(sha) : '' }
    } catch (error) {
      if (error instanceof NoteError) return { path, sha, text: '', issue: error.message }
      throw error
    }
  })
  let coming = changed.length
  // On a new device, saving each note by itself would take longer than the download.
  let fresh: Note[] = []
  async function save() {
    const notesNow = fresh.filter(({ path }) => !notes.has(path))
    fresh = []
    if (notesNow.length) await apply(...notesNow)
  }
  try {
    for await (const { path, sha, text, issue } of downloads) {
      left?.(coming--)
      if (issue) {
        issues.set(path, issue)
        continue
      }
      let local = notes.get(path)
      const ours = !!sha && !!local?.sent?.includes(sha)
      // Renamed here, and edited elsewhere under the old name.
      const renamed = () => [...notes.values()].find((note) => !note.deleted && note.replaces === path)
      const rival =
        local && sha && !ours && (local.deleted ? renamed() : edited(local) && local.text !== text)
          ? local
          : undefined
      const original = rival && (await ancestor(api, rival, copies))
      // Inspect the live entry again after every wait, since the user may be
      // typing. From here on, nothing may wait before it calls apply.
      local = notes.get(path)
      if (local && !sha && local.sent?.includes(deletion)) {
        // Our own deletion arrived, but its reply did not. The note may be back.
        await apply(withoutFile(local))
        continue
      }
      // It moved here a moment ago.
      if (local && sha && local.base === sha) continue
      const other = cameFromElsewhere(path, sha)
      const target = local?.deleted && sha && !ours && !other ? renamed() : undefined
      const followed = target && original !== undefined ? merge(original, target.text, text) : undefined
      if (local && target && followed !== undefined) {
        // The edit follows the note to its new name.
        if (followed !== target.text) merged.push(target.path)
        await apply({ ...target, text: followed, dirty: true }, { ...local, ...settled, base: sha })
        continue
      }
      if (local && edited(local) && local.base && !sha) {
        // Edited here, and renamed elsewhere. The new file still has the version from before.
        const moved = [...tree].filter(([to, id]) => id === local!.base && !notes.has(to))
        if (moved.length === 1) {
          await apply({ ...local, ...settled, path: moved[0][0], replaces: path }, removed(path))
          continue
        }
      }
      // Renamed on two devices in opposite directions. Both would delete it.
      const twin =
        !sha && local?.text && local.base && !local.deleted
          ? [...notes.values()].find(
              (note) => note.deleted && note.base === local!.base && tree.get(note.path) === note.base,
            )
          : undefined
      if (local && twin) {
        await apply({ ...local, ...settled, path: twin.path, replaces: undefined }, removed(path))
        continue
      }
      // Only a choice clears a conflict mark, not a new version from elsewhere.
      const { cursor = 0, conflict } = local ?? {}
      const remote: Note = sha ? { path, text, cursor, base: sha, conflict } : removed(path)
      if (local && ours) {
        // Our own upload arrived, but its reply did not. Later edits build on it.
        await apply({ ...local, ...taken(local, text), base: sha })
      } else if (
        local &&
        edited(local) &&
        (!sha || (local.base ? local.text !== text : differ(local.text, text)))
      ) {
        const own = sha ? combinerOf(path)?.(original, local.text, text) : undefined
        const combined = own ?? (original === undefined ? undefined : merge(original, local.text, text))
        if (combined !== undefined) {
          const dirty = combined !== text
          // Nobody wrote the notes that a plugin combines, so there is nothing to tell.
          if (dirty && combined !== local.text && own === undefined) merged.push(path)
          await apply({ ...local, ...settled, text: combined, base: sha, dirty })
          continue
        }
        const copy = availableName(path, new Set([...used, ...notes.keys()]), 'local conflict')
        // Keep both versions even when the other device deleted the original.
        await apply({ ...local, ...settled, path: copy, base: undefined, conflict: true }, remote)
      } else if (local?.deleted && sha) {
        await apply({ ...remote, conflict: other ? undefined : true })
      } else if (local) {
        await apply(remote)
      } else {
        fresh.push(remote)
        if (fresh.length >= 40) await save()
      }
    }
  } finally {
    await save()
  }
  return { issues, merged }
}

// Write down which versions are on their way. If the reply gets lost, the next
// sync recognizes them as ours. Keep a few, since a slow upload can arrive late.
async function remember(sent: Note[], notes: Map<string, Note>, { hash, latest }: Remote, apply: Apply) {
  const ids = await Promise.all(sent.map((note) => (note.deleted ? deletion : blobId(note.text, hash))))
  const changed = sent.flatMap(({ path }, i) => {
    const id = ids[i]
    const current = notes.get(path)
    if (!id || !current || current.sent?.includes(id)) return []
    // The same text may have been there before. Only later versions are ours.
    current.since = (current.sent && current.since) ?? latest
    current.sent = [...(current.sent ?? []), id].slice(-5)
    return current
  })
  // Full storage must not stop the upload that keeps the text safe.
  if (changed.length) await apply(...changed).catch(() => {})
}

/** What is left to do for a note once GitHub has it. Someone may have gone on typing. */
function landed(sent: Note, current: Note | undefined, sha: string | undefined): Note {
  if (!current || (current.deleted && sent.deleted)) return removed(sent.path, (current ?? sent).text)
  const dirty = sent.text !== current.text || !!sent.deleted !== !!current.deleted
  // The note may have moved again, and then the file from before it still has to go.
  const replaces = !sent.deleted && current.replaces === sent.replaces ? undefined : current.replaces
  return { ...current, ...settled, base: sha, dirty, replaces }
}

type Choice = {
  /** Goes first. */
  preferred?: string
  /** Has to wait. */
  skip?: Pick<Set<string>, 'has'>
  /** Other files that go along, and what to do with their new versions. */
  along?: { files: Note[]; landed(file: Note, sha?: string): Promise<void> }
}

export async function uploadOne(
  notes: Map<string, Note>,
  api: Remote,
  apply: Apply,
  { preferred, skip }: Choice = {},
) {
  const queue = uploads(notes, skip)
  const next = queue.find((n) => n.path === preferred && !n.deleted) ?? queue[0]
  if (!next) return
  const sent = { ...next }
  if (sent.deleted && !sent.base) return apply(removed(sent.path, sent.text))
  await remember([sent], notes, api, apply)
  if (!notes.has(sent.path)) return
  const sha = await api.write(sent)
  await apply(landed(sent, notes.get(sent.path), sha))
}

// More would take GitHub too long, and a slow connection has to start over.
const mostText = 1.5e6

/** Notes that have to arrive together, such as a renamed note and its old file. */
function groups(queue: Note[]) {
  const group = new Map(queue.map((note) => [note.path, [note]]))
  for (const { path, replaces } of queue) {
    const one = group.get(path)!
    const other = group.get(replaces ?? '')
    if (!other || one === other) continue
    one.push(...other)
    for (const note of other) group.set(note.path, one)
  }
  return [...new Set(group.values())]
}

/** Notes that fit in one step. */
function together(notes: Map<string, Note>, api: Remote, { preferred, skip }: Choice, room: number) {
  const batch: Note[] = []
  let size = 0
  const queue = pending(notes).sort(
    (a, b) => Number(b.path === preferred) - Number(a.path === preferred),
  )
  for (const group of groups(queue)) {
    if (group.some(({ path }) => skip?.has(path))) continue
    // The commit replaces whatever is there, so it needs to be what these notes are based on.
    if (api.listed && group.some(({ path, base }) => api.listed!(path) !== base)) continue
    const files = group.filter(({ deleted, base }) => !deleted || base)
    const length = files.reduce((sum, { deleted, text }) => sum + (deleted ? 0 : text.length), 0)
    if (batch.length + files.length > room || (batch.length && size + length > mostText)) continue
    batch.push(...files)
    size += length
  }
  return batch
}

/** Send what fits in one step, or a single file where that is not possible. */
export async function upload(notes: Map<string, Note>, api: Remote, apply: Apply, choice: Choice = {}) {
  const { files = [], landed: arrivedAlong } = choice.along ?? {}
  const room = (api.commit && api.room) ?? 1
  const batch = room > 1 ? together(notes, api, choice, room) : []
  const along = files.slice(0, room - batch.length)
  // One deletion alone could arrive late, when the note is back already.
  if (batch.length + along.length < 2 && !batch[0]?.deleted) {
    if (uploads(notes, choice.skip).length) return uploadOne(notes, api, apply, choice)
    const [file] = files
    return file && arrivedAlong!(file, await api.write(file))
  }
  const copies = batch.map((note) => ({ ...note }))
  await remember(copies, notes, api, apply)
  const sent = copies.filter(({ path }) => notes.has(path))
  const ids = await api.commit!([...sent, ...along])
  await apply(...sent.map((note, i) => landed(note, notes.get(note.path), ids[i])))
  for (const [i, file] of along.entries()) await arrivedAlong!(file, ids[sent.length + i])
}
