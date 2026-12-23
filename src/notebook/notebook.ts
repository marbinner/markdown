export interface Note {
  path: string
  text: string
  cursor: number
  base?: string
  dirty?: boolean
  deleted?: boolean
  example?: boolean
  /** Waits for a review, after edits on two devices or in two windows of this one. */
  conflict?: boolean | 'window'
  /** Git blob ids of our own versions that GitHub has not confirmed yet, or “deleted”. */
  sent?: string[]
  /** The latest commit on GitHub when the first of these was sent. */
  since?: string
  /** Older file on GitHub that this note takes over from, until it has arrived itself. */
  replaces?: string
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

/** Whether a new note can have this path. Git cannot keep a folder next to a note with its name. */
export const isFree = (path: string) => isNote(path) && !/\.md\//i.test(path)

/** The name of a note without its folder. */
export const noteTitle = (path: string) => path.split('/').pop()!.replace(/\.md$/i, '')

export function noteName(value: string) {
  const trimmed = value.trim()
  const name = /\.md$/i.test(trimmed) ? trimmed : trimmed + '.md'
  if (!isNote(name)) throw new Error('Use a file name like Calculus/Limits.md, without hidden folders.')
  if (!isFree(name)) throw new Error('The name of a folder cannot end with .md.')
  return name
}

export function availableName(
  path: string,
  used: Pick<Set<string>, 'has'>,
  label: 'local conflict' | 'restored' | 'imported' | '' = '',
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

// Delete a note on this device. GitHub only needs to hear of it if the note
// may have arrived there.
export function retired(note: Note): Note {
  return { ...note, deleted: true, dirty: !!(note.base || note.sent) }
}
