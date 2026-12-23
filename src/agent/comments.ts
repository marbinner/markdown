import { obj, oneOf, opt, str, type Schema } from '@earendil-works/pi-schema'
import { commentKinds, endOf, newComment, place } from '../notebook/comments.ts'
import type { Comment } from '../notebook/comments.ts'
import type { CommentStore } from '../notebook/commentStore.ts'
import { lineAt } from '../notebook/links.ts'
import { lineFeeds, visible, type Note } from '../notebook/notebook.ts'
import { formulaReport } from './formulaReport.ts'
import type { Entry, Remark } from './notebook.ts'
import { tool } from './tool.ts'

const longest = { quote: 1000, text: 1500, replacement: 4000 }
const most = { run: 30, note: 100 }

/** What the agent can do with comments, unless the site does not show them. */
export function agentComments(
  store: CommentStore,
  record: (remark: Remark) => Promise<void>,
  checking = () => false,
) {
  if (!store.shown) return undefined
  const on = (list: (path: string) => Comment[]) => (path: string) => {
    store.settle(path)
    return list(path)
  }
  return {
    of: on(store.of),
    /** Those that the person did not want, the latest first. */
    dismissed: on(store.dismissed),
    /** The one that someone has open, or that the cursor is on. */
    at(path: string, offset: number) {
      store.settle(path)
      return store.at(path, offset)
    },
    async change(remark: Remark) {
      await record(remark)
      const { path, comment, gone } = remark
      if (!gone) await store.add(path, comment)
      // In a check, the agent takes away what is settled. In a conversation, it
      // does so because of what someone said, and should not come back to it,
      // unless they have changed the passage.
      else if (checking() || comment.passage !== comment.quote) await store.remove(comment.id)
      else await store.dismiss(comment.id)
    },
  }
}
export type AgentComments = NonNullable<ReturnType<typeof agentComments>>

type Host = {
  store: { notes: ReadonlyMap<string, Note>; comments: Pick<CommentStore, 'open' | 'of' | 'noteOf'> }
  openNote: (path: string, line?: number) => void
}
/** Open the note at a comment, or where that was if it is gone. */
export function openRemark({ store, openNote }: Host, remark: Remark, nameOf = (path: string) => path) {
  // It may have changed since, and its note may have another name.
  const path = store.comments.noteOf(remark.comment.id) ?? nameOf(remark.path)
  const now = store.comments.of(path).find(({ id }) => id === remark.comment.id)
  const comment = now ?? remark.comment
  const text = lineFeeds(visible(store.notes.get(path))?.text ?? '')
  const { from, lost } = place(comment, text)
  openNote(path, lost ? undefined : lineAt(text, from))
  store.comments.open(path, comment.id)
}

// Every line of a callout or quote starts with this.
const marker = /^(?:[ \t]*>[ \t]?)+/

type Range = { from: number; to: number }
/**
 * Where a text has a quote. Models copy the words, but not always the spaces,
 * line breaks, markers of a callout or the kind of quotation marks.
 */
function occurrences(text: string, quote: string): Range[] {
  const exact: Range[] = []
  for (let from = text.indexOf(quote); from >= 0; from = text.indexOf(quote, from + 1))
    exact.push({ from, to: from + quote.length })
  if (exact.length) return exact
  const words = quote
    .split('\n')
    .flatMap((line) => line.replace(marker, '').match(/\S+/g) ?? [])
    .map((word) =>
      word
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/["“”„]/g, '["“”„]')
        .replace(/['‘’]/g, "['‘’]"),
    )
  if (!words.length) return []
  const start = marker.test(quote) ? '(?:>[ \\t]*)*' : ''
  const pattern = new RegExp(start + words.join('\\s+(?:>\\s*)*'), 'g')
  return [...text.matchAll(pattern)].map(({ 0: match, index: from }) => ({
    from,
    to: from + match.length,
  }))
}

/** Text without what models get wrong when they copy it. */
const plain = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(marker, ''))
    .join(' ')
    .replace(/["“”„]/g, '"')
    .replace(/['‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

/** The one place in a text that has a quote. `before` are words that stand right before it. */
export function locate(text: string, quote: string, before = ''): Range {
  const all = occurrences(text, quote)
  if (!all.length)
    throw new Error(
      'The note does not have this quote. Read it and copy the passage exactly, with its TeX and Markdown.',
    )
  if (all.length === 1) return all[0]
  const words = plain(before)
  const near = (from: number) => plain(text.slice(Math.max(0, from - 3 * before.length - 200), from))
  const found = words ? all.filter(({ from }) => near(from).endsWith(words)) : all
  if (found.length === 1) return found[0]
  throw new Error(
    !words
      ? `The note has this quote ${all.length} times. Keep the quote and add before: the words that stand right before the one you mean, as many as it takes to tell them apart.`
      : found.length
        ? `The note still has this ${found.length} times. Start before earlier in the text.`
        : `The note has this quote ${all.length} times, but never after these words. Copy into before exactly what stands right before the quote.`,
  )
}

/** Inside a callout, new lines have to belong to it as well. */
function inCallout(replacement: string, text: string, from: number) {
  const start = text.lastIndexOf('\n', from - 1) + 1
  const [prefix] = marker.exec(text.slice(start, start + 200)) ?? []
  if (!prefix) return replacement
  return replacement
    .split('\n')
    .map((line, i) => ((i || from === start) && !marker.test(line) ? prefix + line : line))
    .join('\n')
}

/** Words around a passage that its replacement repeats, as if it were for the whole sentence. */
function doubled(text: string, { from, to }: Range, replacement: string) {
  const words = replacement.match(/\S+/g) ?? []
  const start = text.lastIndexOf('\n', from - 1) + 1
  const end = text.indexOf('\n', to)
  const line = plain(text.slice(start, end < 0 ? undefined : end))
  const passage = plain(text.slice(from, to))
  const again = (words: string[]) => {
    const some = words.join(' ')
    const inside = plain(some)
    return words.length === 4 && line.includes(inside) && !passage.includes(inside) ? some : undefined
  }
  return again(words.slice(0, 4)) ?? again(words.slice(-4))
}

const short = (name: keyof typeof longest, text: string) => {
  if (text.length > longest[name])
    throw new Error(
      `Keep the ${name} below ${longest[name]} characters. This one has ${text.length}. Quote or say only what matters most.`,
    )
}

// What smaller models send instead of the names in the schema.
const synonyms: Record<string, string[]> = {
  id: ['comment_id', 'commentId'],
  path: ['note', 'file'],
  quote: ['passage', 'quoted_text', 'quotedText', 'oldText'],
  text: ['comment', 'message', 'body'],
  replacement: ['suggestion', 'suggested_replacement', 'newText'],
  before: ['context', 'prefix'],
}
function kindOf(said: unknown): Comment['kind'] {
  const word = String(said ?? '').toLowerCase()
  if (/problem|error|gap|issue|mistake|wrong|incorrect|missing|typo/.test(word)) return 'problem'
  if (/question|unclear/.test(word)) return 'question'
  return !word || /remark|comment|note|info|expla|praise|connect/.test(word) ? 'remark' : 'suggestion'
}

/** The agent gets the start of an id, which is enough to tell comments apart. */
const nameOf = ({ id }: Comment) => id.slice(0, 8)
const clip = (text: string, length: number) =>
  text.length > length ? text.slice(0, length).trimEnd() + '…' : text
/** As it stands in the note, since the agent may copy it. */
const quoted = (text: string) => '“' + clip(text, 160) + '”'

const maxListed = 12000
/** The comments on a part of a note, as the agent reads them. */
export function listComments(comments: AgentComments, path: string, text: string, part?: Range) {
  const near = (comment: Comment) =>
    !part || (comment.from < part.to && endOf(comment) > part.from) || comment.from === part.from
  const rows = comments
    .of(path)
    .filter(near)
    .map((comment) => {
      const { kind, passage, quote, from, replacement } = comment
      const about = [`[${nameOf(comment)}] line ${lineAt(text, from)}`, kind, 'on ' + quoted(passage)]
      const rest = [
        clip(comment.text, 600),
        replacement !== undefined && `Suggested instead: ${quoted(replacement)}`,
        passage !== quote && `When you commented, the passage was ${quoted(quote)}`,
      ]
      return `- ${about.join(', ')}: ${rest.filter(Boolean).join(' | ')}`
    })
  const refused = comments
    .dismissed(path)
    .filter((comment) => comment.lost || near(comment))
    .map(
      ({ passage, text, lost }) =>
        `- on ${quoted(passage)}${lost ? ', which the user has rewritten since' : ''}: ${clip(text, 300)}`,
    )
  const list = [
    rows.length && 'Your comments, with their ids:\n' + rows.join('\n'),
    refused.length &&
      'The user dismissed these. Unless they ask, do not say them again, in other words or about the new wording either:\n' +
        refused.join('\n'),
  ]
    .filter(Boolean)
    .join('\n')
  return list.length > maxListed ? list.slice(0, maxListed) + '…\n[More comments omitted]' : list
}

/** What the person means by “this comment” in chat. */
export function commentHere(
  comments: AgentComments,
  { path, offset }: { path: string; offset: number },
) {
  const comment = comments.at(path, offset)
  return comment && { id: nameOf(comment), passage: clip(comment.passage, 300), text: comment.text }
}

const about = {
  quote: 'The passage, copied exactly from the note. As few words as say what you mean.',
  before:
    'Only if the note has the quote more than once: the words right before it, copied exactly. They are not highlighted.',
  text: 'What you have to say, in one or two short sentences of Markdown with $math$. Up to four if a step in a proof needs them.',
  replacement:
    'New text for exactly the quoted words. What stands around them stays, so quote all that you rewrite. To cut words, quote a word next to them as well and give only that word here. Only if you are sure of it.',
}
const kinds = oneOf([...commentKinds], {
  description:
    'problem: wrong or missing. question: unclear or unsettled. suggestion: could be better. remark: anything else, such as an explanation, a connection or a place that the user asked for.',
})

/** Lets the agent comment on passages. `open` finds a note or explains why it cannot. */
export function commentTools(
  comments: AgentComments,
  run: string,
  open: (path: string) => Note,
  path: Schema<string>,
  checking = () => false,
) {
  const made = new Set<string>()
  /** Put together what the person will see, and make sure that it works. */
  function compose(
    note: string,
    range: Range,
    { kind, text, given }: Pick<Comment, 'kind' | 'text'> & { given: string },
    id?: string,
  ) {
    if (!text) throw new Error('The comment has no text.')
    short('text', text)
    short('replacement', given)
    const passage = note.slice(range.from, range.to)
    // Many models fill in every field. No text or the same text suggests nothing.
    const changed = given && inCallout(given, note, range.from)
    const replacement = changed && changed !== passage ? changed : undefined
    // A comment may repeat what is broken in the note. Reading that takes longer.
    const report =
      (formulaReport('', text) && formulaReport(note, text)) +
      (replacement
        ? formulaReport(note, note.slice(0, range.from) + replacement + note.slice(range.to))
        : '')
    if (report) throw new Error('Nothing was saved. Correct this and comment again.' + report)
    const comment = newComment(note, range, { kind, text, replacement }, id)
    if (comment.lost) throw new Error('The note already says what this comment suggests.')
    const twice = replacement && doubled(note, range, replacement)
    if (twice)
      throw new Error(
        `Nothing was saved. The replacement takes the place of the quoted words only, so ${quoted(twice)} would stand there twice. Quote all that you rewrite, or give only the new text for the quote.`,
      )
    return comment
  }
  function passageOf(note: string, words: string, before?: string) {
    const quote = lineFeeds(words).trim()
    if (!quote) throw new Error('Quote the passage that the comment is about.')
    short('quote', quote)
    return locate(note, quote, lineFeeds(before ?? ''))
  }
  /** One of the comments that people see on a note. */
  function find(raw: string, given: string) {
    const { path, text } = open(raw)
    const id = given.trim().replace(/^\[|\]$/g, '')
    const found = comments.of(path).filter((comment) => id.length > 3 && comment.id.startsWith(id))
    return { path, id, note: lineFeeds(text), old: found.length === 1 ? found[0] : undefined }
  }
  /** Whether two passages are about the same words. */
  const alike = (a: Range, b: Range) =>
    2 * (Math.min(a.to, b.to) - Math.max(a.from, b.from)) > Math.max(a.to - a.from, b.to - b.from)
  const rangeOf = (comment: Comment) => ({ from: comment.from, to: endOf(comment) })

  const add = tool(
    'comment',
    'Highlight a passage of a note and put a short comment next to it, where the user sees both. The note itself stays unchanged. Use it for what you find in the text, and to show where something is. Call it once for each comment, and make all these calls in one reply.',
    obj({
      path,
      quote: str({ description: about.quote }),
      before: opt(str({ description: about.before })),
      kind: kinds,
      text: str({ description: about.text }),
      replacement: opt(str({ description: about.replacement })),
    }),
    async (args) => {
      const { path, text: source } = open(args.path)
      const note = lineFeeds(source)
      const range = passageOf(note, args.quote, args.before)
      const text = lineFeeds(args.text).trim()
      const there = comments.of(path)
      const same = (other: Comment) => other.from === range.from && other.text === text
      if (there.some(same)) return 'This comment is already there.'
      /** In a check, one comment on the same words is enough, unless it only showed where they are. */
      const repeats = (other: Comment) =>
        checking() && alike(rangeOf(other), range) && (other.kind !== 'remark' || args.kind === 'remark')
      const refused = comments
        .dismissed(path)
        .find((other) => !other.lost && (repeats(other) || (same(other) && other.kind !== 'remark')))
      if (refused)
        throw new Error(
          `The user has dismissed your comment on these words: ${quoted(refused.text)} Do not say that again. If you have another point, quote only the words that it is about.`,
        )
      const known = there.find((other) => !made.has(other.id) && repeats(other))
      if (known)
        throw new Error(
          `Your comment ${nameOf(known)} is on these words already: ${quoted(known.text)} Change that one with revise_comment if it no longer fits. If you have another point, quote only the words that it is about.`,
        )
      if (made.size >= most.run)
        throw new Error(
          `You left ${made.size} comments, which is enough for one answer. Tell the user what else matters.`,
        )
      if (there.length >= most.note)
        throw new Error('This note has too many comments already. Tell the user what else matters.')
      const given = lineFeeds(args.replacement ?? '').trim()
      const comment = compose(note, range, { kind: args.kind, text, given })
      await comments.change({ kind: 'comment', run, path, comment })
      made.add(comment.id)
      return `Commented on line ${lineAt(note, range.from)} of ${path}. The id is ${nameOf(comment)}.`
    },
  )
  const revise = tool(
    'revise_comment',
    'Change one of your comments that no longer fits, instead of adding another. Leave out what stays the same. The user sees only the new version, so write it as if it were the first.',
    obj({
      path,
      id: str({ description: 'The id of the comment, as read shows it.' }),
      quote: opt(str({ description: 'Another passage for it. ' + about.quote })),
      before: opt(str({ description: about.before })),
      kind: opt(kinds),
      text: opt(str({ description: about.text })),
      replacement: opt(str({ description: about.replacement + ' Empty to suggest none.' })),
    }),
    async (args) => {
      const { path, id, note, old } = find(args.path, args.id)
      if (!old)
        throw new Error(
          `There is no comment ${id} on ${path} any more. It is settled, its passage has gone, or the user dismissed it. Read the note, and comment again only if there is still something to say.`,
        )
      const moved = args.quote?.trim() ? passageOf(note, args.quote, args.before) : undefined
      const range = moved ?? { from: old.from, to: endOf(old) }
      const text = lineFeeds(args.text ?? '').trim() || old.text
      // What it suggested was for the words that were there.
      const fits = !moved && old.passage === old.quote
      const given = lineFeeds(args.replacement ?? (fits ? (old.replacement ?? '') : '')).trim()
      const comment = compose(note, range, { kind: args.kind ?? old.kind, text, given }, old.id)
      if (JSON.stringify(comment) === JSON.stringify(old)) return 'This comment says that already.'
      await comments.change({ kind: 'comment', run, path, comment, before: old })
      const dropped = args.replacement === undefined && old.replacement && !comment.replacement
      return (
        `Changed the comment on line ${lineAt(note, range.from)} of ${path}.` +
        (dropped
          ? ' It no longer suggests a new text, since that was for the old passage. Call this again with replacement if you still want one.'
          : '')
      )
    },
  )
  const remove = tool(
    'remove_comment',
    'Take away one of your comments that is settled, wrong or no longer of use.',
    obj({ path, id: str({ description: 'The id of the comment, as read shows it.' }) }),
    async (args) => {
      const { path, note, old } = find(args.path, args.id)
      // It goes away by itself once the text says what it suggested.
      if (!old) return 'This comment is no longer there, so nothing is left to do.'
      await comments.change({ kind: 'comment', run, path, comment: old, gone: true })
      return `Removed the comment on line ${lineAt(note, old.from)} of ${path}.`
    },
  )

  for (const each of [add, revise, remove]) each.prepareArguments = plainArguments as never
  return [add, revise, remove]
}

/** Give arguments the names that the tools know. */
function plainArguments(raw: unknown) {
  const args = { ...(raw as Record<string, unknown>) }
  for (const [name, others] of Object.entries(synonyms))
    for (const other of others) {
      args[name] ??= args[other]
      delete args[other]
    }
  for (const name of Object.keys(args))
    if (args[name] === null || args[name] === undefined) delete args[name]
  // Only a new comment has to have a kind.
  if ('kind' in args || !('id' in args)) args.kind = kindOf(args.kind)
  return args
}

/** Whether a comment is new in a run. */
export const firstSaid = (log: readonly Entry[], run: string, id: string) =>
  log.some((e) => e.kind === 'comment' && e.run === run && e.comment.id === id && !e.before && !e.gone)
/** What a run did to the comments, in a few words. */
export function tally(log: readonly Entry[], run: string) {
  const states = new Map<string, { fresh: boolean; gone: boolean }>()
  for (const entry of log) {
    if (entry.kind !== 'comment' || entry.run !== run) continue
    const { comment, before, gone } = entry
    const fresh = states.get(comment.id)?.fresh ?? (!before && !gone)
    states.set(comment.id, { fresh, gone: !!gone })
  }
  const all = [...states.values()]
  const added = all.filter(({ fresh, gone }) => fresh && !gone).length
  const changed = all.filter(({ fresh, gone }) => !fresh && !gone).length
  const removed = all.filter(({ fresh, gone }) => !fresh && gone).length
  const parts = [
    `${added || 'No'} new comment${added === 1 ? '' : 's'}`,
    changed && changed + ' changed',
    removed && removed + ' removed',
  ]
  return parts.filter(Boolean).join(', ')
}
