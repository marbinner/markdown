import { retired, visible, visibleNotes, type Note } from './notebook'

// When two edits of a note cannot be combined, one keeps the name of the note
// and the other moves to "Name (local conflict).md". A deletion that met an edit
// leaves just one of the two.

export const conflicts = (notes: ReadonlyMap<string, Note>) =>
  visibleNotes(notes).filter((n) => n.conflict)

export const originalPath = (copy: Note) =>
  copy.path.replace(/ \(local conflict\)(?: \d+)?(?=\.md$)/i, '')

export function otherVersion(notes: ReadonlyMap<string, Note>, copy: Note) {
  const path = originalPath(copy)
  return path === copy.path ? undefined : visible(notes.get(path))
}

// Keep one text under the original name and drop the copy.
export function settle(notes: ReadonlyMap<string, Note>, copy: Note, text: string): Note[] {
  const path = originalPath(copy)
  if (path === copy.path) return [{ ...copy, conflict: false }]
  const old = notes.get(path)
  const note: Note = {
    ...(old ?? { path, cursor: copy.cursor }),
    text,
    conflict: false,
    deleted: false,
    dirty: !old || old.dirty || old.text !== text,
    // The copy may be on GitHub already. It can go once this text has arrived.
    replaces: copy.path,
  }
  return [note, { ...retired(copy), conflict: false }]
}
