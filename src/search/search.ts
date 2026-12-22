import type { Note } from '../notebook/notebook.ts'

type RankedHit = Hit & { score: number }
type Match = { score: number; positions: number[] }
export type Hit = {
  path: string
  label: string
  positions: number[]
  line?: number
  column?: number
  /** Start of the result snippet within its source line. */
  offset?: number
}

// Lowercasing a dotted capital I normally inserts an extra combining mark.
// Keep offsets aligned with the original text for highlighting and jumps.
function fold(text: string) {
  const lower = text.toLowerCase()
  return lower.length === text.length ? lower : text.replaceAll('İ', 'I').toLowerCase()
}

// Scope the cache to an open picker. An edit can mutate an existing Note,
// while sync can replace it altogether. In either case read the latest text.
export function noteIndex() {
  type Indexed = { source: string; lines: string[]; lower: string[] }
  const cache = new WeakMap<Note, Indexed>()
  return (note: Note) => {
    const cached = cache.get(note)
    if (cached?.source === note.text) return cached
    const lines = note.text.split(/\r\n?|\n/)
    let lower: string[] | undefined
    const indexed = {
      source: note.text,
      lines,
      // Browsing recent files only needs the original preview lines.
      get lower() {
        lower ??= lines.map(fold)
        return lower
      },
    }
    cache.set(note, indexed)
    return indexed
  }
}

// Positions are UTF-16 offsets, as used by CodeMirror and String.slice.
function match(lower: string, needle: string, maxGap = Infinity): Match | undefined {
  if (!needle) return { score: 0, positions: [] }
  if (lower.length < needle.length) return
  const exact = lower.indexOf(needle)
  const positions: number[] = []
  if (exact >= 0) {
    for (let i = 0; i < needle.length; i++) positions.push(exact + i)
  } else {
    // Find the end of a match, then walk back to drop unrelated leading letters.
    let start = 0
    while (start < lower.length) {
      let end = start - 1
      for (let i = 0; i < needle.length; i++) {
        end = lower.indexOf(needle[i], end + 1)
        if (end < 0) return
      }
      let pos = end + 1
      for (let i = needle.length - 1; i >= 0; i--) {
        pos = lower.lastIndexOf(needle[i], pos - 1)
        positions[i] = pos
      }
      if (end - pos + 1 - needle.length <= maxGap) break
      // All earlier starting points would also exceed the gap budget.
      start = end - needle.length - maxGap + 2
    }
    if (start >= lower.length) return
  }
  let score = exact >= 0 ? 50 : 0
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i]
    if (!pos || /[\s/_.-]/.test(lower[pos - 1])) score += 14
    if (i) score -= Math.min(12, pos - positions[i - 1] - 1)
  }
  return { score, positions }
}

// Prefer short basenames over directory matches.
export function fuzzy(label: string, term: string) {
  const lower = fold(label)
  const needle = fold(term).trim()
  const hit = match(lower, needle)
  if (!hit || !needle) return hit
  const start = lower.lastIndexOf('/') + 1
  const base = lower.slice(start)
  if (base === needle || base === needle + '.md') hit.score += 100
  if (hit.positions[0] >= start) hit.score += 20
  hit.score -= label.length / 10
  return hit
}

function snippet(path: string, text: string, line: number, positions: number[]): Hit {
  const column = positions[0]
  const offset = Math.max(column - 24, 0)
  return {
    path,
    line,
    column,
    offset,
    label: text.slice(offset, positions.at(-1)! + 73),
    positions: positions.map((i) => i - offset),
  }
}

// Keep one row per note. Literal paths win, but an exact line can beat a loose path match.
export function findFiles(notes: Note[], query: string, contents = true, read = noteIndex()): Hit[] {
  const needle = fold(query.trim())
  if (!needle) return notes.map(({ path }) => ({ path, label: path, positions: [] }))
  const hits: RankedHit[] = []
  const maxGap = Math.max(8, needle.length * 3)
  for (const note of notes) {
    const { path } = note
    const name = fuzzy(path, needle)
    let best: RankedHit | undefined = name && { ...name, label: path, path }
    if (contents && !fold(path).includes(needle)) {
      const { lines, lower } = read(note)
      for (let i = 0; i < lines.length; i++) {
        const hit = match(lower[i], needle, maxGap)
        if (!hit) continue
        const score = hit.score - Math.min(10, lines[i].length / 100)
        if (!best || score > best.score)
          best = { ...snippet(path, lines[i], i + 1, hit.positions), score }
      }
    }
    if (best) hits.push(best)
  }
  return hits.sort((a, b) => b.score - a.score)
}

export function grep(notes: Note[], query: string, limit = 200, read = noteIndex()): Hit[] {
  const needle = fold(query.trim())
  const hits: Hit[] = []
  if (!needle) return hits
  for (const note of notes) {
    const { lines, lower } = read(note)
    for (let i = 0; i < lines.length; i++) {
      const column = lower[i].indexOf(needle)
      if (column < 0) continue
      hits.push(
        snippet(
          note.path,
          lines[i],
          i + 1,
          Array.from({ length: needle.length }, (_, i) => column + i),
        ),
      )
      if (hits.length === limit) return hits
    }
  }
  return hits
}
