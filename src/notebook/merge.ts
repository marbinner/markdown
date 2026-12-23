import { diff } from '@codemirror/merge'
import { lineFeeds } from './notebook.ts'

// Lines `from` to `to` of the original became `lines`.
type Edit = { from: number; to: number; lines: string[] }

const same = (a: Edit, b: Edit) =>
  a.from === b.from && a.to === b.to && a.lines.join('\n') === b.lines.join('\n')

// Combine two versions of one text. Returns nothing when both changed the same
// line or lines next to each other, since only a person can tell what to keep.
export function merge(original: string, mine: string, theirs: string) {
  const [base, ...versions] = [original, mine, theirs].map((text) => lineFeeds(text).split('\n'))
  // Compare whole lines by giving each distinct one a character of its own.
  // Stay below the surrogate pairs, which only mean something together.
  const codes = new Map<string, string>()
  for (const line of [base, ...versions].flat())
    if (!codes.has(line)) codes.set(line, String.fromCharCode(codes.size))
  if (codes.size > 0xd800) return undefined
  const encode = (lines: string[]) => lines.map((line) => codes.get(line)).join('')
  const edits = versions.flatMap((lines) =>
    // The limit keeps two huge and very different versions from taking forever.
    diff(encode(base), encode(lines), { scanLimit: 5000 }).map(({ fromA, toA, fromB, toB }): Edit => ({
      from: fromA,
      to: toA,
      lines: lines.slice(fromB, toB),
    })),
  )
  edits.sort((a, b) => a.from - b.from || a.to - b.to)
  const result: string[] = []
  let last: Edit | undefined
  for (const edit of edits) {
    // Edits of one version never touch, so these are from different versions.
    if (last && edit.from <= last.to) {
      if (same(last, edit)) continue
      return undefined
    }
    result.push(...base.slice(last?.to ?? 0, edit.from), ...edit.lines)
    last = edit
  }
  return [...result, ...base.slice(last?.to ?? 0)].join('\n')
}

/** The original is missing if GitHub never had one. Returns nothing if only a person can tell what to keep. */
export type Combine = (original: string | undefined, mine: string, theirs: string) => string | undefined

/** How to combine notes that a plugin writes, by path. */
export const combiners = new Map<string, Combine>()
