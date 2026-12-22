// Positions are UTF-16 offsets, as used by CodeMirror and String.slice.

const variants: Record<string, string> = { Ł: 'L', ł: 'l', Ø: 'O', ø: 'o', '‘': "'", '’': "'" }
const plain = (char: string) => variants[char] ?? (char < '\u2010' ? char.normalize('NFD')[0] : '-')

// "poincare" finds Poincaré and "hahn-banach" finds Hahn–Banach. Every letter
// keeps its place, so offsets still fit the original text.
export const fold = (text: string) =>
  text.replace(/[\u00c0-\u024f\u1e00-\u1eff\u2010-\u2015‘’]/g, plain).toLowerCase()

export type Terms = { phrase: string; words: string[] }
export function terms(query: string): Terms {
  const phrase = fold(query).trim().replace(/\s+/g, ' ')
  return { phrase, words: phrase ? [...new Set(phrase.split(' '))] : [] }
}

const letter = /[\p{L}\p{N}]/u
const edge = (text: string, at: number) =>
  !at || at === text.length || !letter.test(text[at - 1]) || !letter.test(text[at])
export const span = (at: number, length: number) => Array.from({ length }, (_, i) => at + i)
/** Sort positions and drop repeated ones, for words that overlap. */
export const ordered = (positions: Iterable<number>) => [...new Set(positions)].sort((a, b) => a - b)

/** How well a word fits: only inside another word, at the start of one, or as a whole. */
export const [inside, start, whole] = [1, 2, 3]

/** Find the best place for a word. A fit of 0 means that it is not there. */
export function find(text: string, word: string, from = 0) {
  let best = { at: -1, fit: 0 }
  for (let at = text.indexOf(word, from); at >= 0; at = text.indexOf(word, at + 1)) {
    const fit = !edge(text, at) ? inside : edge(text, at + word.length) ? whole : start
    if (fit > best.fit) best = { at, fit }
    if (fit === whole) break
  }
  return best
}

// Mark every place where a word starts. Only fall back to the middle of a word
// when there is nothing better, so "ring" skips "string" next to "rings".
export function marks(lower: string, { phrase, words }: Terms) {
  const found = new Set<number>()
  for (const word of words.length > 1 ? [phrase, ...words] : words) {
    const { fit } = find(lower, word)
    if (!fit) continue
    for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + word.length))
      if (fit === inside || edge(lower, at)) for (const pos of span(at, word.length)) found.add(pos)
  }
  return ordered(found)
}

/** Find the letters of a word in order, with at most `maxGap` others between them. */
export function scattered(text: string, word: string, maxGap = Infinity, from = 0) {
  const positions: number[] = []
  while (true) {
    // Find the end of a match, then walk back to drop unrelated leading letters.
    let end = from - 1
    for (let i = 0; i < word.length; i++) {
      end = text.indexOf(word[i], end + 1)
      if (end < 0) return undefined
    }
    let pos = end + 1
    for (let i = word.length - 1; i >= 0; i--) {
      pos = text.lastIndexOf(word[i], pos - 1)
      positions[i] = pos
    }
    if (end - pos + 1 - word.length <= maxGap) return positions
    // All earlier starting points would also exceed the gap budget.
    from = end - word.length - maxGap + 2
  }
}

// Allow one missed, extra, mistyped or transposed letter in a longer word.
export function typo(a: string, b: string) {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i)
  if (b.length > a.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}

/** Accept scattered letters that begin a word, such as "gsn" for Gaussian. */
export function abbreviation(text: string, word: string, maxGap: number) {
  let positions = scattered(text, word, maxGap)
  while (positions && !edge(text, positions[0]))
    positions = scattered(text, word, maxGap, positions[0] + 1)
  return positions
}

/** Accept an abbreviation or one mistyped letter in a word. */
export function nearly(text: string, word: string) {
  const letters = abbreviation(text, word, Math.max(8, word.length * 3))
  if (letters) return letters
  const similar = [...text.matchAll(/[\p{L}\p{N}]+/gu)].find(([other]) => typo(word, other))
  return similar && span(similar.index, similar[0].length)
}

/** Text is long, so accept only letters that are close together. */
export const guessLine = (lower: string, phrase: string) => abbreviation(lower, phrase, phrase.length)

/** Where to highlight a query in a line of text. */
export function highlights(text: string, query: string, loose = false) {
  const lower = fold(text)
  const search = terms(query)
  const found = marks(lower, search)
  return found.length || !loose ? found : (guessLine(lower, search.phrase) ?? [])
}
