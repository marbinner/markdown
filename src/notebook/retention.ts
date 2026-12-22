import type { Note } from './notebook'

export type Kept = { key: number; path: string; deleted: boolean; size: number }

const maxOlder = 100
const maxOlderSize = 10e6
const maxLatestSize = 20e6

// Choose recovery copies to drop, given all of them oldest first. The latest
// copy of a note only ever goes for lack of space, largest first. So no other
// change, however many notes it touches, can push out the last draft of a note.
// Older copies thin out where there are most of them, so an hour of writing in
// one note cannot erase the history of the others. Sizes count characters.
export function expired(copies: Kept[]) {
  const latest = new Map<string, Kept>()
  const older = new Map<string, Kept[]>()
  for (const copy of copies) {
    const note = copy.path + (copy.deleted ? '\0' : '')
    const previous = latest.get(note)
    if (previous) older.set(note, [...(older.get(note) ?? []), previous])
    latest.set(note, copy)
  }
  // The copy that was just made always stays.
  const others = [...latest.values()].filter((copy) => copy !== copies.at(-1))
  const size = (copy: Kept) => copy.size
  return [
    ...trim([...older.values()], maxOlder, () => 1),
    ...trim([...older.values()], maxOlderSize, size),
    ...trim(
      others.map((copy) => [copy]),
      maxLatestSize,
      size,
    ),
  ]
}

// Take the oldest copy from the heaviest group until the rest fits.
function trim(groups: Kept[][], limit: number, weigh: (copy: Kept) => number) {
  const weight = (group: Kept[]) => group.reduce((sum, copy) => sum + weigh(copy), 0)
  const dropped: number[] = []
  for (let total = weight(groups.flat()); total > limit;) {
    const copy = groups.reduce((a, b) => (weight(b) > weight(a) ? b : a)).shift()!
    total -= weigh(copy)
    dropped.push(copy.key)
  }
  return dropped
}

/** GitHub has this exact text, so Version history can bring it back. */
export const onGitHub = (note?: Note) => !!note?.base && !note.dirty

// Whether to keep a copy of the text that `next` replaces. `age` is the time in
// milliseconds since the last copy of this note, and `agent` marks its edits.
export function needsCopy(before: Note, next: Note, { age = 0, agent = false }) {
  if (next.deleted) return true
  if (before.text === next.text) return false
  // Another version of this note was chosen to settle a conflict.
  if (next.replaces && next.replaces !== before.replaces) return true
  if (onGitHub(before)) return false
  const removed = Math.abs(before.text.length - next.text.length)
  return (
    agent ||
    // Sync combined this text with edits from another device.
    before.base !== next.base ||
    age > 60000 ||
    removed > Math.max(8, before.text.length / 3)
  )
}
