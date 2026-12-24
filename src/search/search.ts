import { lineFeeds, type Note } from '../notebook/notebook.ts'
import { isArchive } from '../notebook/stream.ts'
import {
  find,
  fold,
  inside,
  guessLine,
  highlights,
  marks,
  nearly,
  ordered,
  span,
  terms,
  whole,
  type Terms,
} from './words.ts'

export type Hit = {
  path: string
  /** Where the words appear in the path. */
  names: number[]
  /** The path, or the matching part of a line. */
  label: string
  positions: number[]
  line?: number
  column?: number
  /** The letters are there, but not as words of their own. */
  loose?: boolean
}

// The letters of a pasted image would match almost any short word.
const withoutImages = (text: string) =>
  text.replace(/(?<=;base64,)[\w+/=]+/g, (data) => ' '.repeat(data.length))

// Scope the cache to an open picker. An edit can mutate an existing Note,
// while sync can replace it altogether. In either case read the latest text.
export function noteIndex() {
  const cache = new WeakMap<Note, ReturnType<typeof index>>()
  function index(note: Note) {
    const text = lineFeeds(note.text)
    let lower: string | undefined
    let lowerLines: string[] | undefined
    return {
      source: note.text,
      lines: text.split('\n'),
      // Browsing recent files only needs the original preview lines.
      get lower() {
        return (lower ??= fold(withoutImages(text)))
      },
      get lowerLines() {
        return (lowerLines ??= this.lower.split('\n'))
      },
    }
  }
  return (note: Note) => {
    const cached = cache.get(note)
    if (cached?.source === note.text) return cached
    const indexed = index(note)
    cache.set(note, indexed)
    return indexed
  }
}
type Read = ReturnType<typeof noteIndex>
// What the archive says is in other notes, too, and that is where people want to go.
const last = (path: string) => (isArchive(path) ? 1 : 0)
type Indexed = ReturnType<Read>

// Show the text around each match and leave out what is between them.
function excerpt(text: string, matches: { at: number; length: number }[]) {
  const parts: { from: number; to: number }[] = []
  for (const { at, length } of matches.sort((a, b) => a.at - b.at)) {
    const last = parts.at(-1)
    const to = at + length + 24
    if (last && at < last.to + 30) last.to = Math.max(last.to, to)
    else {
      // Begin with a whole word, unless the text has no spaces here.
      const from = Math.max(0, at - 24)
      parts.push({ from: from && from + text.slice(from, at).indexOf(' ') + 1, to })
    }
  }
  parts.at(-1)!.to += 48
  return parts.map(({ from, to }) => text.slice(from, to)).join(' … ')
}

function lineHit({ lines, lowerLines }: Indexed, row: number, search: Terms) {
  const line = lowerLines[row]
  const places = (words: string[]) =>
    words.map((word) => ({ at: find(line, word).at, length: word.length })).filter(({ at }) => at >= 0)
  const phrase = places([search.phrase])
  const matches = phrase.length ? phrase : places(search.words)
  const label = excerpt(lines[row], matches)
  return { line: row + 1, column: matches[0].at, label, positions: marks(fold(label), search) }
}

// Pick the lines with most of the words. Words from the path are known already,
// so "spectral converse" finds the line about the converse in Spectral theorem.
function bestLines(lines: string[], { phrase, words }: Terms, known: boolean[]) {
  let best = { found: 0, covered: 0 }
  let rows: number[] = []
  for (let row = 0; row < lines.length; row++) {
    let found = 0
    let covered = 0
    for (let i = 0; i < words.length; i++) {
      const here = lines[row].includes(words[i])
      if (here) found++
      if (here || known[i]) covered++
    }
    const better = covered - best.covered || found - best.found
    if (!found || better < 0) continue
    if (better > 0) {
      best = { found, covered }
      rows = []
    }
    rows.push(row)
  }
  return { ...best, rows: rows.map((row) => ({ row, fit: find(lines[row], phrase).fit })) }
}

// "analysis/spectral" also finds Analysis/Functional/Spectral theorem.
function steps(path: string, word: string) {
  const positions: number[] = []
  let from = 0
  for (const part of word.split(/(\/)/)) {
    const at = path.indexOf(part, from)
    if (at < 0) return
    positions.push(...span(at, part.length))
    from = at + part.length
  }
  return positions
}

const inText = 5
const inFolder = 30
const inName = 60

// Names count more than folders, and folders more than text.
function inPath(path: string, word: string) {
  for (const [place, from] of [
    [inName, path.lastIndexOf('/') + 1],
    [inFolder, 0],
  ]) {
    const { at, fit } = find(path, word, from)
    if (fit) return { score: place + 10 * fit, positions: span(at, word.length) }
  }
  const positions = steps(path, word)
  return positions && { score: inFolder, positions }
}

// Try the name before the whole path, and prefer letters close together.
function guess(path: string, word: string) {
  const name = path.lastIndexOf('/') + 1
  const named = nearly(path.slice(name), word)?.map((pos) => pos + name)
  const positions = named ?? nearly(path, word)
  if (!positions) return undefined
  const width = positions.at(-1)! - positions[0] + 1
  return { score: (named ? 10 : 0) + (10 * word.length) / width, positions }
}

// Every note ends in .md, so the extension never tells notes apart.
const extension = /\.(md?)?\s*$/i

// Score a note that has every word in its path or text, in any order.
function rank(note: Note, { phrase, words }: Terms, read?: () => Indexed) {
  const path = fold(note.path.replace(extension, ''))
  const names: number[] = []
  const known: boolean[] = []
  let sum = 0
  let loose = false
  for (const word of words) {
    let place = inPath(path, word)
    const fit = place || !read ? 0 : find(read().lower, word).fit
    if (!place && fit <= inside) {
      // Letters inside other words are a guess, and so are letters with gaps.
      loose = true
      place = guess(path, word)
      if (!place && !fit) return
    }
    known.push(!!place)
    names.push(...(place?.positions ?? []))
    sum += place?.score ?? inText * fit
  }
  let row: number | undefined
  if (known.includes(false)) {
    const { found, rows } = bestLines(read!().lowerLines, { phrase, words }, known)
    row = rows.reduce((best, next) => (next.fit > best.fit ? next : best)).row
    sum += inText * found
  }
  let score = sum / words.length
  // Prefer the note that has these words as its name and nothing else.
  const nameLength = path.length - path.lastIndexOf('/') - 1
  if (nameLength === phrase.length && sum === words.length * (inName + 10 * whole)) score += 20
  if (words.length > 1) {
    if (find(path, phrase).fit > inside) score += 200
    else if (read && find(read().lower, phrase).fit > inside) score += 100
  }
  score -= (loose ? 1000 : 0) + 500 * last(note.path)
  return { note, names: ordered(names), row, loose, score }
}

/** One result for each note. Earlier notes win ties. */
export function findFiles(
  notes: Note[],
  query: string,
  contents = true,
  read = noteIndex(),
  limit = 200,
): Hit[] {
  const search = terms(query.replace(extension, ''))
  if (!search.phrase) return notes.map(({ path }) => ({ path, names: [], label: path, positions: [] }))
  const ranked = notes.flatMap(
    (note) => rank(note, search, contents ? () => read(note) : undefined) ?? [],
  )
  if (!ranked.length && contents) return guessLines(notes, search.phrase, limit, read)
  return ranked
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ note, names, row, loose }) => {
      const { path } = note
      const text =
        row === undefined ? { label: path, positions: names } : lineHit(read(note), row, search)
      return { path, names, loose, ...text }
    })
}

// When nothing else matches, look for the letters of the query in the text.
function guessLines(notes: Note[], phrase: string, limit: number, read: Read): Hit[] {
  const guesses = notes.flatMap((note) => {
    const { lines, lowerLines } = read(note)
    const found = lowerLines.flatMap((line, row) => {
      const letters = guessLine(line, phrase)
      return letters ? { row, at: letters[0], length: letters.at(-1)! - letters[0] + 1 } : []
    })
    if (!found.length) return []
    const { row, at, length } = found.reduce((best, next) => (next.length < best.length ? next : best))
    const label = excerpt(lines[row], [{ at, length }])
    const positions = highlights(label, phrase, true)
    const place = { line: row + 1, column: at }
    return { path: note.path, names: [], label, positions, ...place, loose: true, length }
  })
  return guesses.sort((a, b) => a.length - b.length).slice(0, limit)
}

/** Find lines. A word may also come from the path or another line of the note. */
export function grep(notes: Note[], query: string, limit = 200, read = noteIndex()): Hit[] {
  const search = terms(query)
  const { words } = search
  if (!words.length) return []
  const ranked = notes.flatMap((note) => {
    const path = fold(note.path)
    const { lower, lowerLines } = read(note)
    const name = path.lastIndexOf('/')
    const places = words.map((word) => path.lastIndexOf(word))
    const known = places.map((at) => at >= 0)
    if (!words.every((word, i) => known[i] || lower.includes(word))) return []
    const { found, covered, rows } = bestLines(lowerLines, search, known)
    // Names count more than folders, and folders more than the rest of the line.
    const named = places.reduce((sum, at) => sum + (at > name ? 2 : at >= 0 ? 1 : 0), 0)
    // One line is enough when the words are spread over the note.
    return rows.slice(0, covered === words.length ? rows.length : 1).map(({ row, fit }) => ({
      note,
      path,
      row,
      score: (fit > inside ? 1e9 : 0) + named * 1e6 + (covered + found) * 1e3 + fit,
    }))
  })
  return ranked
    .sort((a, b) => last(a.note.path) - last(b.note.path) || b.score - a.score)
    .slice(0, limit)
    .map(({ note, path, row }) => ({
      path: note.path,
      names: marks(path, search),
      ...lineHit(read(note), row, search),
    }))
}
