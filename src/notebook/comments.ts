import type { ChangeDesc, Text } from '@codemirror/state'

export const commentKinds = ['problem', 'question', 'suggestion'] as const

/**
 * A remark about a passage of a note. It is kept next to the note, in this
 * browser only, and never in its text.
 */
export type Comment = {
  id: string
  kind: (typeof commentKinds)[number]
  /** Markdown with math. */
  text: string
  /** What the passage could say instead. */
  replacement?: string
  /** The passage when someone commented on it. */
  quote: string
  /** What the passage says now, and where it starts. */
  passage: string
  from: number
  /** The text around it, which tells it from the same words elsewhere. */
  before: string
  after: string
  /** The passage is gone. It can still come back, for example with an undo. */
  lost: boolean
}
type Slice = (from: number, to: number) => string

/** How much of the text around a passage to remember. */
const around = 40
/** So much of it has to be the same before a passage counts as found. */
const enough = 8
/** A longer passage that is there only once needs nothing around it. */
const telling = 20

export const endOf = ({ from, passage }: Comment) => from + passage.length

const word = /\\?\p{L}+|\p{N}+|[^\s\p{L}\p{N}]/gu

/** Whether at least half of the words are still there. */
function survives(quote: string, passage: string) {
  if (quote === passage) return true
  if (!passage.trim() || passage.length > 3 * quote.length + 200) return false
  const [left, words]: string[][] = [passage, quote].map((text) => text.match(word) ?? [])
  const kept = words.filter((word) => {
    const at = left.indexOf(word)
    return at >= 0 && left.splice(at, 1)
  })
  return 2 * kept.length >= words.length
}

/** Whether the text already says what the comment suggests. */
function done(replacement: string | undefined, slice: Slice, from: number, passage: string) {
  const start = from - (replacement?.indexOf(passage) ?? -1)
  if (!replacement?.includes(passage) || start < 0) return false
  return slice(start, start + replacement.length) === replacement
}

/** Put a comment on what is between two offsets. It is lost if that says something else. */
function anchor(comment: Comment, slice: Slice, from: number, to: number): Comment {
  const passage = slice(from, to)
  if (!survives(comment.quote, passage) || done(comment.replacement, slice, from, passage))
    return { ...comment, lost: true }
  const before = slice(Math.max(0, from - around), from)
  return { ...comment, from, passage, before, after: slice(to, to + around), lost: false }
}

/** How many characters two texts share, counted from their start. */
function shared(a: string, b: string) {
  let length = 0
  while (length < a.length && a[length] === b[length]) length++
  return length
}
const reversed = (text: string) => [...text].reverse().join('')

/** The one place where a passage stands between the same words as before. */
function find(text: string, passage: string, { from, before, after }: Comment) {
  const fits = (at: number) => {
    const end = at + passage.length
    const start = text.slice(Math.max(0, at - around), at)
    return shared(reversed(start), reversed(before)) + shared(text.slice(end, end + around), after)
  }
  const all = before.length + after.length
  if (from >= 0 && text.startsWith(passage, from) && fits(from) === all) return from
  let best = { at: -1, fit: -1 }
  let count = 0
  let tied = false
  for (let at = text.indexOf(passage); at >= 0; at = text.indexOf(passage, at + 1)) {
    const fit = fits(at)
    count++
    tied = fit === best.fit || (tied && fit < best.fit)
    if (fit > best.fit) best = { at, fit }
  }
  const sure = best.fit >= Math.min(enough, all) || (count === 1 && passage.length >= telling)
  return sure && !tied ? best.at : -1
}

/** Find the passage again in a text that has changed without the comment. */
export function place(comment: Comment, text: string): Comment {
  const { passage, quote, lost } = comment
  const slice: Slice = (from, to) => text.slice(from, to)
  // Someone who takes back an edit gets the original passage.
  for (const words of lost ? [quote, passage] : [passage, quote]) {
    const from = find(text, words, comment)
    if (from >= 0) return anchor(comment, slice, from, from + words.length)
  }
  return { ...comment, lost: true }
}

/** Look for a lost passage in what an edit has put into the note. */
function returned(comment: Comment, changes: ChangeDesc, doc: Text): Comment {
  const reach = Math.max(comment.quote.length, comment.passage.length) + around
  let found = { ...comment, from: changes.mapPos(comment.from) }
  changes.iterChangedRanges((_from, _to, start, end) => {
    if (!found.lost || start === end) return
    const first = Math.max(0, start - reach)
    const near = place({ ...found, from: found.from - first }, doc.sliceString(first, end + reach))
    if (!near.lost) found = { ...near, from: near.from + first }
  })
  return found
}

/** Keep a comment on its passage while someone edits the note. */
export function follow(comment: Comment, changes: ChangeDesc, doc: Text): Comment {
  if (comment.lost) return returned(comment, changes, doc)
  const { quote, passage } = comment
  const slice: Slice = (from, to) => doc.sliceString(from, to)
  // What someone writes right before or after the passage does not belong to it,
  // unless they have just removed its first or last word.
  let from = changes.mapPos(comment.from, passage[0] === quote[0] ? 1 : -1)
  let to = changes.mapPos(endOf(comment), -1)
  const end = changes.mapPos(endOf(comment), passage.at(-1) === quote.at(-1) ? -1 : 1)
  if (!/\s/.test(slice(to, end))) to = end
  if (from >= to) return { ...comment, from, lost: true }
  if (slice(from, to) !== quote) {
    // An undo can put back the words at its ends.
    const first = Math.max(0, from - quote.length + 1)
    const at = slice(first, to + quote.length - 1).indexOf(quote)
    if (at >= 0) [from, to] = [first + at, first + at + quote.length]
  }
  return anchor(comment, slice, from, to)
}

/** Comment on what is between two offsets of a text. */
export function newComment(
  text: string,
  { from, to }: { from: number; to: number },
  remark: Pick<Comment, 'kind' | 'text' | 'replacement'>,
): Comment {
  const quote = text.slice(from, to)
  const blank = {
    id: crypto.randomUUID(),
    quote,
    passage: quote,
    from,
    before: '',
    after: '',
    lost: false,
  }
  return anchor({ ...remark, ...blank }, (from, to) => text.slice(from, to), from, to)
}

/** Whether something from storage is a comment. */
export function isComment(value: unknown): value is Comment {
  const { id, kind, text, quote, passage, from, before, after } = (value ?? {}) as Partial<Comment>
  return (
    commentKinds.includes(kind!) &&
    Number.isInteger(from) &&
    [id, text, quote, passage, before, after].every((part) => typeof part === 'string')
  )
}
