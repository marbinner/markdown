import { obj, oneOf, opt, str, type Static } from '@earendil-works/pi-schema'
import { commentKinds, newComment, place } from '../notebook/comments.ts'
import type { Comment } from '../notebook/comments.ts'
import type { CommentStore } from '../notebook/commentStore.ts'
import { lineAt } from '../notebook/links.ts'
import { lineFeeds, visible, type Note } from '../notebook/notebook.ts'
import { formulaReport } from './formulaReport.ts'
import type { Remark } from './notebook.ts'
import { tool } from './tool.ts'

const longest = { quote: 1000, text: 1500, replacement: 4000 }
const most = { run: 30, note: 100 }

/** What the agent can do with comments, unless the site does not show them. */
export function agentComments(store: CommentStore, record: (remark: Remark) => Promise<void>) {
  if (!store.shown) return undefined
  return {
    of(path: string) {
      store.settle(path)
      return store.of(path)
    },
    async add(remark: Remark) {
      await record(remark)
      await store.add(remark.path, remark.comment)
    },
  }
}
export type AgentComments = NonNullable<ReturnType<typeof agentComments>>

type Host = {
  store: { notes: ReadonlyMap<string, Note>; comments: Pick<CommentStore, 'open'> }
  openNote: (path: string, line?: number) => void
}
/** Open the note at a comment, or where that was if it is gone. */
export function openRemark({ store, openNote }: Host, { path, comment }: Remark) {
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

/** The one place in a text that has a quote. */
export function locate(text: string, quote: string): Range {
  const found = occurrences(text, quote)
  if (found.length === 1) return found[0]
  if (!found.length)
    throw new Error(
      'The note does not have this quote. Read it and copy the passage exactly, with its TeX and Markdown.',
    )
  const lines = found.slice(0, 10).map(({ from }) => lineAt(text, from))
  throw new Error(
    `The note has this quote ${found.length} times, on lines ${lines.join(', ')}${found.length > 10 ? ' and more' : ''}. Quote more of the text around the one you mean.`,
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

const short = (name: keyof typeof longest, text: string) => {
  if (text.length > longest[name])
    throw new Error(
      `Keep the ${name} below ${longest[name]} characters. This one has ${text.length}. Quote or say only what matters most.`,
    )
}

// What smaller models send instead of the names in the schema.
const synonyms: Record<string, string[]> = {
  path: ['note', 'file'],
  quote: ['passage', 'quoted_text', 'quotedText', 'oldText'],
  text: ['comment', 'message', 'body'],
  replacement: ['suggestion', 'suggested_replacement', 'newText'],
}
function kindOf(said: unknown): Comment['kind'] {
  const word = String(said).toLowerCase()
  if (/problem|error|gap|issue|mistake|wrong|incorrect|missing/.test(word)) return 'problem'
  return /question|unclear/.test(word) ? 'question' : 'suggestion'
}

/** Lets the agent comment on a passage. `open` finds a note or explains why it cannot. */
export function commentTool(comments: AgentComments, run: string, open: (path: string) => Note) {
  let count = 0
  const comment = tool(
    'comment',
    'Put a comment next to a passage of a note, for a check or review that the user asked for. The note itself stays unchanged. Call it once for each comment.',
    obj({
      path: str(),
      quote: str({
        description: 'The passage, copied exactly from the note. A few words that are there only once.',
      }),
      kind: oneOf([...commentKinds]),
      text: str({ description: 'One to four sentences of Markdown with $math$.' }),
      replacement: opt(
        str({ description: 'New text for the whole quote, only if you are sure of it.' }),
      ),
    }),
    async (args) => {
      const { path, text: source } = open(args.path)
      const note = lineFeeds(source)
      const [quote, text] = [args.quote, args.text].map((part) => lineFeeds(part).trim())
      if (!quote) throw new Error('Quote the passage that the comment is about.')
      if (!text) throw new Error('The comment has no text.')
      short('quote', quote)
      short('text', text)
      const range = locate(note, quote)
      const passage = note.slice(range.from, range.to)
      // Many models fill in every field. No text or the same text suggests nothing.
      const given = lineFeeds(args.replacement ?? '').trim()
      short('replacement', given)
      const changed = given && inCallout(given, note, range.from)
      const replacement = changed && changed !== passage ? changed : undefined

      const there = comments.of(path)
      if (there.some((other) => other.from === range.from && other.text === text))
        return 'This comment is already there.'
      if (count >= most.run)
        throw new Error(
          `You left ${count} comments, which is enough for one answer. Tell the user what else matters.`,
        )
      if (there.length >= most.note)
        throw new Error('This note has too many comments already. Tell the user what else matters.')
      // A comment may repeat what is broken in the note. Reading that takes longer.
      const report =
        (formulaReport('', text) && formulaReport(note, text)) +
        (replacement
          ? formulaReport(note, note.slice(0, range.from) + replacement + note.slice(range.to))
          : '')
      if (report) throw new Error('Nothing was added. Correct this and comment again.' + report)

      const comment = newComment(note, range, { kind: args.kind, text, replacement })
      if (comment.lost) throw new Error('The note already says what this comment suggests.')
      await comments.add({ kind: 'comment', run, path, comment })
      count++
      return `Commented on line ${lineAt(note, range.from)} of ${path}.`
    },
  )
  comment.prepareArguments = (raw) => {
    const args = { ...(raw as Record<string, unknown>) }
    for (const [name, others] of Object.entries(synonyms))
      for (const other of others) {
        args[name] ??= args[other]
        delete args[other]
      }
    if (args.replacement === null || args.replacement === undefined) delete args.replacement
    return { ...args, kind: kindOf(args.kind) } as Static<typeof comment.parameters>
  }
  return comment
}
