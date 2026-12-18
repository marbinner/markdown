import type { Note } from './notebook.ts'

// Prefer adjacent letters, word boundaries and short basenames over directory matches.
export function fuzzy(label: string, term: string) {
  const lower = label.toLowerCase()
  const needle = term.toLowerCase().trim()
  if (!needle) return { score: 0, positions: [] as number[] }
  const positions: number[] = []
  const exact = lower.indexOf(needle)
  let pos = exact < 0 ? 0 : exact
  let score = exact >= 0 ? 50 : 0
  for (const char of needle) {
    const index = lower.indexOf(char, pos)
    if (index < 0) return
    if (!index || /[\s/_.-]/.test(lower[index - 1])) score += 14
    if (index === pos) score += 6
    else if (pos) score -= Math.min(12, index - pos)
    positions.push(index)
    pos = index + char.length
  }
  const base = lower.slice(lower.lastIndexOf('/') + 1)
  if (base === needle || base === needle + '.md') score += 100
  if (positions[0] >= lower.lastIndexOf('/') + 1) score += 20
  return { score: score - label.length / 10, positions }
}

export type Hit = {
  path: string
  label: string
  positions: number[]
  line?: number
  column?: number
}

export function findFiles(notes: Note[], query: string): Hit[] {
  return notes
    .flatMap(({ path }) => {
      const hit = fuzzy(path, query)
      return hit ? [{ ...hit, label: path, path }] : []
    })
    .sort((a, b) => b.score - a.score)
}

export function grep(notes: Note[], query: string, limit = 200): Hit[] {
  const needle = query.toLowerCase().trim()
  const hits: Hit[] = []
  if (!needle) return hits
  for (const note of notes) {
    let line = 0
    for (const text of note.text.split(/\r?\n/)) {
      line++
      const column = text.toLowerCase().indexOf(needle)
      if (column < 0) continue
      const from = Math.max(column - 32, 0)
      hits.push({
        path: note.path,
        line,
        column,
        label: text.slice(from, column + needle.length + 72),
        positions: Array.from({ length: needle.length }, (_, i) => column - from + i),
      })
      if (hits.length === limit) return hits
    }
  }
  return hits
}
