export interface Note {
  path: string
  text: string
  cursor: number
  base?: string
  dirty?: boolean
  deleted?: boolean
  example?: boolean
  conflict?: boolean
}

export function visible(note?: Note) {
  return note && !note.deleted ? note : undefined
}

export function visibleNotes(notes: ReadonlyMap<string, Note>) {
  return [...notes.values()].filter((note) => !note.deleted)
}

export const lineFeeds = (text: string) => text.replace(/\r\n?/g, '\n')

const pathLimit = 512
export const isNote = (path: string) =>
  /\.md$/i.test(path) &&
  path.length <= pathLimit &&
  !/[\\\u0000-\u001f\u007f]/.test(path) &&
  path.split('/').every((p) => p.trim() === p && p.length > 0 && !p.startsWith('.'))

export function noteName(value: string) {
  const trimmed = value.trim()
  const name = /\.md$/i.test(trimmed) ? trimmed : trimmed + '.md'
  if (!isNote(name)) throw new Error('Use a file name like Calculus/Limits.md, without hidden folders.')
  return name
}

export function availableName(
  path: string,
  used: Pick<Set<string>, 'has'>,
  label: 'local conflict' | 'restored' | '' = '',
) {
  if (!label && !used.has(path)) return path
  const stem = path.slice(0, -3)
  const start = stem.lastIndexOf('/') + 1
  for (let n = label ? 1 : 2; ; n++) {
    const suffix = (label ? ' (' + label + ')' : '') + (n > 1 ? ' ' + n : '') + '.md'
    // Keep generated copies syncable. Fall back to the root only when even
    // the first character of the file name cannot fit in the original folder.
    const limit = pathLimit - suffix.length
    const prefix = stem
      .slice(0, limit)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
    const name = (prefix.length > start ? prefix : stem.slice(start)) + suffix
    if (!used.has(name)) return name
  }
}

export function pending(notes: Map<string, Note>) {
  // Save destinations before processing the source deletion of a rename.
  return Array.from(notes.values())
    .filter((n) => n.dirty)
    .sort((a, b) => Number(!!a.deleted) - Number(!!b.deleted))
}

// What can go to GitHub now. Keep a deleted original there until every new copy
// has arrived, even if GitHub refuses the renamed note.
export function uploads(notes: Map<string, Note>, skip: Pick<Set<string>, 'has'> = new Set()) {
  const queue = pending(notes)
  const unsaved = queue.some((n) => !n.deleted && !n.base)
  return queue.filter((n) => !skip.has(n.path) && !(n.deleted && n.base && unsaved))
}

// A problem with a single note. The rest of the notebook can still sync.
export class NoteError extends Error {}
export type Issues = Map<string, string>

export interface Remote {
  tree(): Promise<Map<string, string>>
  read(sha: string): Promise<string>
  write(note: Note): Promise<string | undefined>
}

type Apply = (...changes: Note[]) => Promise<void>
// A deleted note with no base and no dirty flag can be forgotten.
function removed(path: string): Note {
  return { path, text: '', cursor: 0, deleted: true }
}

// Inspect live entries again after network waits. The user may be typing while
// a read is in flight, or immediately after a PUT but before its response.
// Return the notes that could not be read. Their local versions stay untouched.
export async function reconcile(notes: Map<string, Note>, api: Remote, apply: Apply) {
  const issues: Issues = new Map()
  const tree = await api.tree()
  const used = new Set([...notes.keys(), ...tree.keys()])
  for (const path of used) {
    const sha = tree.get(path)
    const before = notes.get(path)
    if (before?.base === sha) continue
    let text = ''
    try {
      if (sha) text = await api.read(sha)
    } catch (error) {
      if (!(error instanceof NoteError)) throw error
      issues.set(path, error.message)
      continue
    }
    const local = notes.get(path)
    const remote: Note = sha ? { path, text, cursor: local?.cursor ?? 0, base: sha } : removed(path)
    if (local?.dirty && !local.deleted && (!sha || local.text !== text)) {
      const copy = availableName(path, new Set([...used, ...notes.keys()]), 'local conflict')
      // Keep both versions even when the other device deleted the original.
      await apply({ ...local, path: copy, base: undefined, conflict: true }, remote)
    } else if (local?.deleted && sha) {
      await apply({ ...remote, conflict: true })
    } else {
      await apply(remote)
    }
  }
  return issues
}

export async function uploadOne(
  notes: Map<string, Note>,
  api: Remote,
  apply: Apply,
  preferred?: string,
  skip?: Pick<Set<string>, 'has'>,
) {
  const queue = uploads(notes, skip)
  const next = queue.find((n) => n.path === preferred && !n.deleted) ?? queue[0]
  if (!next) return
  const sent = { ...next }
  if (sent.deleted && !sent.base) return apply(removed(sent.path))
  const sha = await api.write(sent)
  const current = notes.get(sent.path)
  if (!current || (current.deleted && sent.deleted)) return apply(removed(sent.path))
  const changed = sent.text !== current.text || !!sent.deleted !== !!current.deleted
  await apply({ ...current, base: sha, dirty: changed })
}
