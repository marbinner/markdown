import { diff } from '@codemirror/merge'
import { lineFeeds } from './notebook.ts'

/** Parts `from` to `to` of the original, such as lines or words, became `parts`. */
export type Edit = { from: number; to: number; parts: string[] }

const same = (a: Edit, b: Edit) =>
  a.from === b.from && a.to === b.to && a.parts.join('\n') === b.parts.join('\n')

/** What each version changes in the original. Returns nothing if there is too much to compare. */
export function editsOf(base: string[], ...versions: string[][]): Edit[][] | undefined {
  // Compare whole parts by giving each distinct one a character of its own.
  // Stay below the surrogate pairs, which only mean something together.
  const codes = new Map<string, string>()
  for (const part of [base, ...versions].flat())
    if (!codes.has(part)) codes.set(part, String.fromCharCode(codes.size))
  if (codes.size > 0xd800) return undefined
  const encode = (parts: string[]) => parts.map((part) => codes.get(part)).join('')
  return versions.map((parts) =>
    // The limit keeps two huge and very different versions from taking forever.
    diff(encode(base), encode(parts), { scanLimit: 5000 }).map(({ fromA, toA, fromB, toB }) => ({
      from: fromA,
      to: toA,
      parts: parts.slice(fromB, toB),
    })),
  )
}

// Combine two versions of one text. Returns nothing when both changed the same
// line or lines next to each other, since only a person can tell what to keep.
export function merge(original: string, mine: string, theirs: string) {
  const [base, ...versions] = [original, mine, theirs].map((text) => lineFeeds(text).split('\n'))
  const edits = editsOf(base, ...versions)?.flat()
  if (!edits) return undefined
  edits.sort((a, b) => a.from - b.from || a.to - b.to)
  const result: string[] = []
  let last: Edit | undefined
  for (const edit of edits) {
    // Edits of one version never touch, so these are from different versions.
    if (last && edit.from <= last.to) {
      if (same(last, edit)) continue
      return undefined
    }
    result.push(...base.slice(last?.to ?? 0, edit.from), ...edit.parts)
    last = edit
  }
  return [...result, ...base.slice(last?.to ?? 0)].join('\n')
}

/** The original is missing if GitHub never had one. Returns nothing if only a person can tell what to keep. */
export type Combine = (original: string | undefined, mine: string, theirs: string) => string | undefined

/** How to combine notes that a plugin writes, by path. */
export const combiners = new Map<string, Combine>()
