export type Kept = { key: number; path: string; deleted: boolean }

const maxDeleted = 50
const maxDrafts = 50

// Choose snapshots to drop, given all of them oldest first. Deleted notes have
// their own allowance. Drafts thin out the note with the most copies, so an
// hour of writing in one note cannot erase the history of the others.
export function expired(snapshots: Kept[]) {
  const deleted = snapshots.filter((s) => s.deleted)
  const result = deleted.slice(0, Math.max(0, deleted.length - maxDeleted)).map((s) => s.key)
  const drafts = new Map<string, number[]>()
  let count = 0
  for (const { key, path, deleted } of snapshots) {
    if (deleted) continue
    const keys = drafts.get(path)
    if (keys) keys.push(key)
    else drafts.set(path, [key])
    count++
  }
  for (; count > maxDrafts; count--) {
    let largest: number[] = []
    for (const keys of drafts.values()) if (keys.length > largest.length) largest = keys
    result.push(largest.shift()!)
  }
  return result
}
