import { arr, bool, int, obj, opt, str, type Static } from '@earendil-works/pi-schema'
import { tool } from './tool.ts'
import { RE2JS } from 're2js'
import { isFree, isNote, lineFeeds, visible } from '../notebook/notebook.ts'
import { isCheckNote } from './checks.ts'
import { commentTools, listComments } from './comments.ts'
import { formulaReport } from './formulaReport.ts'
import { keepImages, withoutImages } from './images.ts'
import { guidancePath } from './instructions.ts'
import { cleanPath, type Change, type Notebook } from './notebook.ts'
import type { Question } from './question.ts'

const path = str({ description: 'Markdown path relative to the notebook root, including .md' })
const pattern = str({ minLength: 1, maxLength: 512 })
const limit = opt(int({ minimum: 1 }))
const dir = opt(str({ description: 'Directory relative to the notebook root. Defaults to ".".' }))
const maxRead = 48000

function glob(pattern: string) {
  const source = pattern.replace(/[.+^$(){}|[\]\\]|\*\*\/|\*\*|\*|\?/g, (s) => {
    if (s === '**/') return '(.*/)?'
    if (s === '**') return '.*'
    if (s === '*') return '[^/]*'
    if (s === '?') return '[^/]'
    return '\\' + s
  })
  const re = RE2JS.compile(source)
  return (path: string) => re.matches(pattern.includes('/') ? path : path.split('/').at(-1)!)
}

function listed(items: string[], limit: number) {
  const text = items.slice(0, limit).join('\n')
  if (items.length > limit || text.length > maxRead)
    return text.slice(0, maxRead) + '\n[More matches omitted]'
  return text || 'No matches.'
}

// Losing the text of a shorter note is easy to see and to undo.
const longNote = 1000

// Like Pi, match all replacements against the original text. Never partially
// apply a batch or choose between multiple occurrences on the user's behalf.
export function replaceExact(text: string, edits: { oldText: string; newText: string }[]) {
  const spans = edits
    .map(({ oldText, newText }) => {
      const old = lineFeeds(oldText)
      const from = text.indexOf(old)
      if (!old || from < 0 || from !== text.lastIndexOf(old))
        throw new Error('oldText must match exactly once. Read the note and include unique context.')
      return { from, to: from + old.length, insert: lineFeeds(newText) }
    })
    .sort((a, b) => a.from - b.from)
  let result = '',
    end = 0
  for (const span of spans) {
    if (span.from < end) throw new Error('Edits overlap. Combine them into one replacement.')
    result += text.slice(end, span.from) + span.insert
    end = span.to
  }
  return result + text.slice(end)
}

export function notebookTools(
  book: Notebook,
  run: string,
  ask: (question: Question) => Promise<boolean>,
  /** Notes that a search leaves out. */
  hidden: (path: string) => boolean = () => false,
) {
  const { notes } = book
  const versions = new Map([...notes].map(([path, n]) => [path, visible(n)?.text]))
  // Compare with the start of the run. Several small edits can remove as much as
  // a single large one.
  const originals = new Map(versions)
  const agreed = new Set<string>()
  const read = new Set<string>()
  const paths = (folder = '.') => {
    const base = cleanPath(folder).replace(/\/$/, '')
    const prefix = !base || base === '.' ? '' : base + '/'
    return [...notes.values()]
      .filter((n) => !n.deleted && isNote(n.path) && n.path.startsWith(prefix) && !hidden(n.path))
      .map((n) => n.path.slice(prefix.length))
      .sort()
  }
  function file(raw: string) {
    const path = cleanPath(raw)
    if (!(notes.has(path) ? isNote : isFree)(path))
      throw new Error('Use a relative .md path inside the notebook.')
    if (notes.get(path)?.deleted) throw new Error('Note was deleted. Choose a new path.')
    return path
  }
  function open(raw: string) {
    // Someone may rename a note while the agent works on it.
    const path = file(book.nameOf?.(cleanPath(raw)) ?? raw)
    const note = notes.get(path)
    if (!note) throw new Error('Note not found: ' + path)
    return note
  }
  // Most edits apply at once and can be undone. Ask before one that changes how
  // the agent itself behaves from now on, or that leaves little of a note.
  function concern(path: string, after: string): Omit<Question, 'before' | 'after'> | undefined {
    if (path === guidancePath)
      return {
        title: 'Let the agent change ' + path + '?',
        detail: 'Its text becomes part of the agent’s instructions in every later chat.',
      }
    if (isCheckNote(path))
      return {
        title: 'Let the agent change ' + path + '?',
        detail: 'Its text tells the agent how to do this from now on.',
      }
    const original = withoutImages(originals.get(path) ?? '').trim()
    const left = withoutImages(after).trim()
    if (agreed.has(path) || !original) return
    const detail = 'You can still get it back with /undo afterwards.'
    if (!left) return { title: 'Let the agent empty ' + path + '?', detail }
    if (original.length >= longNote && left.length < original.length / 2)
      return { title: 'Let the agent remove most of ' + path + '?', detail }
    return undefined
  }
  function unchanged(path: string, whole: boolean) {
    const current = visible(notes.get(path))
    if (current?.text !== versions.get(path))
      throw new Error('File changed. Read it again before editing.')
    if (current && whole && withoutImages(current.text) !== current.text)
      throw new Error('This note has embedded images that write would erase. Use edit instead.')
    if (current && whole && !read.has(path))
      throw new Error(
        'Read the complete existing note before overwriting it, or use edit for targeted changes.',
      )
    return current
  }
  async function save(path: string, after: string, whole: boolean) {
    if (book.checking)
      throw new Error(
        'This is a check, so the notes stay as they are until you are done. Suggest changes in your answer or as comments.',
      )
    let current = unchanged(path, whole)
    if (current?.text === after) return 'No changes to ' + path
    const question = concern(path, after)
    if (question) {
      if (!(await ask({ ...question, before: current?.text ?? '', after })))
        throw new Error(
          'The user did not allow this change. ' + path + ' stays as it was. Do not try again.',
        )
      agreed.add(path)
      // The note may have changed while the question was open.
      current = unchanged(path, whole)
    }
    const entry: Change = {
      kind: 'change',
      run,
      path,
      after,
      before: current && { text: current.text, example: current.example, cursor: current.cursor },
    }
    await book.commit(entry, { cursor: 0, ...current, path, text: after, dirty: true, example: false })
    versions.set(path, after)
    if (whole) read.add(path)
    return (
      'Saved ' +
      path +
      ' (' +
      after.length +
      ' characters).' +
      formulaReport(entry.before?.text ?? '', after)
    )
  }
  /** What stands next to some lines of a note. */
  function commentsOn(path: string, first: number, end: number) {
    if (!book.comments) return ''
    const lines = lineFeeds(visible(notes.get(path))!.text).split('\n')
    const start = (line: number) => lines.slice(0, line).join('\n').length + (line ? 1 : 0)
    const list = listComments(book.comments, path, lines.join('\n'), {
      from: start(first),
      to: start(end),
    })
    return list && '\n\n[Comments next to these lines. They are not part of the note.]\n' + list
  }
  const edit = obj({ oldText: str({ minLength: 1 }), newText: str() })
  const replace = tool(
    'edit',
    'Replace exact unique passages in a note. All edits must match the original text and cannot overlap.',
    obj({
      path,
      edits: arr(edit, { minItems: 1, maxItems: 200 }),
    }),
    (args) => {
      const { path, text } = open(args.path)
      for (const { oldText, newText } of args.edits) keepImages(oldText + newText)
      return save(path, replaceExact(lineFeeds(text), args.edits), false)
    },
  )
  // Pi also accepts the older single-replacement call shape.
  replace.prepareArguments = (raw) => {
    if (raw && typeof raw === 'object' && 'oldText' in raw && 'newText' in raw && !('edits' in raw)) {
      const { oldText, newText, ...rest } = raw
      raw = { ...rest, edits: [{ oldText, newText }] }
    }
    return raw as Static<typeof replace.parameters>
  }
  return [
    tool(
      'ls',
      'List files and subdirectories. Directories end with /.',
      obj({ path: dir, limit }),
      ({ path, limit = 500 }) =>
        listed([...new Set(paths(path).map((p) => p.split(/(?<=\/)/)[0]))], limit),
    ),
    tool(
      'find',
      'Find note paths by glob such as **/*.md, *.md or notes/part?.md.',
      obj({ path: dir, pattern, limit }),
      ({ path, pattern, limit = 500 }) => listed(paths(path).filter(glob(pattern)), limit),
    ),
    tool(
      'grep',
      'Search notes by RE2 regex or literal string. Returns file:line: text.',
      obj({
        path: opt(str()),
        pattern,
        ignoreCase: opt(bool()),
        literal: opt(bool()),
        glob: opt(str({ maxLength: 512 })),
        limit,
      }),
      ({ path = '.', pattern, literal, ignoreCase, glob: only, limit = 100 }) => {
        const re = RE2JS.compile(
          literal ? RE2JS.quote(pattern) : pattern,
          ignoreCase ? RE2JS.CASE_INSENSITIVE : 0,
        )
        const match = only && glob(only)
        const base = cleanPath(path).replace(/\/$/, '')
        const hits: string[] = []
        for (const n of notes.values()) {
          if (
            n.deleted ||
            !isNote(n.path) ||
            (base && base !== '.' && n.path !== base && !n.path.startsWith(base + '/')) ||
            (match && !match(n.path))
          )
            continue
          let line = 0
          for (const s of lineFeeds(n.text).split('\n')) {
            line++
            if (re.test(s)) hits.push(n.path + ':' + line + ': ' + withoutImages(s).slice(0, 500))
            if (hits.length > Math.min(500, limit)) return listed(hits, Math.min(500, limit))
          }
        }
        return listed(hits, limit)
      },
    ),
    tool(
      'read',
      'Read a Markdown note. offset is the first line (1-based), limit is a line count. The data of embedded images is left out. The comments on these lines come after the text.',
      obj({
        path,
        offset: opt(int({ minimum: 1 })),
        limit,
      }),
      (args) => {
        const { path, text } = open(args.path)
        const lines = withoutImages(lineFeeds(text)).split('\n')
        const start = (args.offset ?? 1) - 1
        if (start >= lines.length) throw new Error('File has ' + lines.length + ' lines.')
        const end = Math.min(start + (args.limit ?? 2000), lines.length)
        let out = '',
          i = start
        while (i < end && (i === start || out.length + lines[i].length + 1 <= maxRead)) {
          out += (i > start ? '\n' : '') + lines[i++]
        }
        if (versions.get(path) !== text) {
          // The user wrote in the note meanwhile. Protect that text as well.
          read.delete(path)
          agreed.delete(path)
          if (text.length > (originals.get(path)?.length ?? 0)) originals.set(path, text)
        }
        if (start === 0 && i === lines.length && out.length <= maxRead) read.add(path)
        versions.set(path, text)
        if (out.length > maxRead) return out.slice(0, maxRead) + '\n[Long line truncated]'
        if (i < lines.length) out += '\n[Use offset=' + (i + 1) + ' to continue]'
        return out + commentsOn(path, start, i)
      },
    ),
    replace,
    tool(
      'write',
      'Create or replace an entire Markdown note. Read an existing note first. Prefer edit for targeted changes.',
      obj({ path, content: str() }),
      (args) => {
        keepImages(args.content)
        return save(file(args.path), lineFeeds(args.content), true)
      },
    ),
    ...(book.comments ? commentTools(book.comments, run, open, path, () => !!book.checking) : []),
  ]
}
