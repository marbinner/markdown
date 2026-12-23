import { isFree, isNote, visible, visibleNotes, type Note } from './notebook.ts'

// Folders exist only in the paths of their notes. Written out, a folder ends
// with a slash, so that it never looks like a note.

/** Old and new paths of notes that move together. */
export type Moves = ReadonlyMap<string, string>
type Notes = ReadonlyMap<string, Note>

export const isFolder = (path: string) => path.endsWith('/')

/** The folder around a note or a folder. Empty at the top level. */
export const folderOf = (path: string) => path.replace(/[^/]+\/?$/, '')

/** A note itself, or every note in a folder and the folders inside it. */
export const notesAt = (notes: Notes, path: string) =>
  visibleNotes(notes).filter((note) =>
    isFolder(path) ? note.path.startsWith(path) : note.path === path,
  )

export function folderName(value: string) {
  const name = value.trim().replace(/^\/+|\/+$/g, '')
  if (!isNote(name + '/a.md'))
    throw new Error('Use a folder name like Math/Topology, without hidden folders.')
  if (!isFree(name + '/a.md')) throw new Error('The name of a folder cannot end with .md.')
  return name + '/'
}

/**
 * Work out what a new path for a note or a folder means, before anything
 * changes. `taken` lists the new paths that other notes have, and `others` the
 * notes that are in the new folder already.
 */
export function planMove(notes: Notes, from: string, to: string) {
  if (isFolder(from) && to !== from && to.startsWith(from))
    throw new Error('A folder cannot move into itself.')
  const moves = new Map<string, string>()
  if (to !== from)
    for (const { path } of notesAt(notes, from)) moves.set(path, to + path.slice(from.length))
  if (![...moves.values()].every(isNote)) throw new Error('Choose a shorter name.')
  const taken = [...moves.values()].filter((path) => visible(notes.get(path)))
  const others = isFolder(to) ? notesAt(notes, to).filter(({ path }) => !moves.has(path)) : []
  return { moves, taken, others: to === from ? 0 : others.length }
}

/**
 * The same note under a new path. Until GitHub hears that an earlier note at
 * this path was deleted, build on that one, so that the text replaces it there.
 */
export function moved(note: Note, path: string, gone?: Note): Note {
  const earlier = note.replaces === path ? undefined : note.replaces
  return {
    ...note,
    path,
    base: gone?.base,
    sent: gone?.sent,
    since: gone?.since,
    replaces: note.base || note.sent ? note.path : earlier,
    dirty: true,
    example: false,
  }
}

/** The note as it was before a deletion, whether or not GitHub has heard of that. */
export function restored(note: Note, gone?: Note): Note {
  const { base, sent, since } = gone ?? {}
  return { ...note, base, sent, since, dirty: note.dirty || (!note.example && base !== note.base) }
}
