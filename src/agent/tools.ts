import { arr, bool, int, obj, opt, str, type Static } from '@earendil-works/pi-schema'
import { tool } from './tool.ts'
import { RE2JS } from 're2js'
import { isNote, lineFeeds, visible } from '../notebook/notebook.ts'
import type { Notebook, Change } from './notebook.ts'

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

// An embedded image is tens of thousands of characters that a text model can't
// see. Leave its data out of what the agent reads, and never save the stand-in.
const imageData = /(data:image\/[\w.+-]+;base64,)[\w+/=]{64,}/g
const omitted = '[image data omitted]'
const withoutImages = (text: string) => text.replace(imageData, '$1' + omitted)
function keepImages(text: string) {
  if (text.includes(omitted))
    throw new Error('Keep embedded images. Use edit on the text around them and leave their data alone.')
}

const clean = (path: string) => path.replace(/^(?:\.\/)+/, '')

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

export function notebookTools(book: Notebook, run: string) {
  const { notes } = book
  const versions = new Map([...notes].map(([path, n]) => [path, visible(n)?.text]))
  const read = new Set<string>()
  const paths = (folder = '.') => {
    const base = clean(folder).replace(/\/$/, '')
    const prefix = !base || base === '.' ? '' : base + '/'
    return [...notes.values()]
      .filter((n) => !n.deleted && isNote(n.path) && n.path.startsWith(prefix))
      .map((n) => n.path.slice(prefix.length))
      .sort()
  }
  function file(raw: string) {
    const path = clean(raw)
    if (!isNote(path)) throw new Error('Use a relative .md path inside the notebook.')
    if (notes.get(path)?.deleted) throw new Error('Note was deleted. Choose a new path.')
    return path
  }
  async function save(path: string, after: string, whole: boolean) {
    const current = visible(notes.get(path))
    if (current?.text !== versions.get(path))
      throw new Error('File changed. Read it again before editing.')
    if (current && whole && withoutImages(current.text) !== current.text)
      throw new Error('This note has embedded images that write would erase. Use edit instead.')
    if (current && whole && !read.has(path))
      throw new Error(
        'Read the complete existing note before overwriting it, or use edit for targeted changes.',
      )
    if (current?.text === after) return 'No changes to ' + path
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
    return 'Saved ' + path + ' (' + after.length + ' characters).'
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
      const path = file(args.path)
      const note = notes.get(path)
      if (!note) throw new Error('Note not found: ' + path)
      for (const { oldText, newText } of args.edits) keepImages(oldText + newText)
      return save(path, replaceExact(lineFeeds(note.text), args.edits), false)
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
        const base = clean(path).replace(/\/$/, '')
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
      'Read a Markdown note. offset is the first line (1-based), limit is a line count. The data of embedded images is left out.',
      obj({
        path,
        offset: opt(int({ minimum: 1 })),
        limit,
      }),
      (args) => {
        const path = file(args.path)
        const note = notes.get(path)
        if (!note) throw new Error('Note not found: ' + path)
        const lines = withoutImages(lineFeeds(note.text)).split('\n')
        const start = (args.offset ?? 1) - 1
        if (start >= lines.length) throw new Error('File has ' + lines.length + ' lines.')
        const end = Math.min(start + (args.limit ?? 2000), lines.length)
        let out = '',
          i = start
        while (i < end && (i === start || out.length + lines[i].length + 1 <= maxRead)) {
          out += (i > start ? '\n' : '') + lines[i++]
        }
        if (versions.get(path) !== note.text) read.delete(path)
        if (start === 0 && i === lines.length && out.length <= maxRead) read.add(path)
        versions.set(path, note.text)
        if (out.length > maxRead) return out.slice(0, maxRead) + '\n[Long line truncated]'
        return out + (i < lines.length ? '\n[Use offset=' + (i + 1) + ' to continue]' : '')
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
  ]
}
