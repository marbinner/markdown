import { labelPattern, referencePattern } from '../render/equations.ts'
import type { Note } from './notebook.ts'
import { isArchive } from './stream.ts'

// Which labels the notes define and refer to. Rendering finds that out exactly,
// but takes too long for all notes at once. Reading the TeX commands does not.

type Text = Pick<Note, 'path' | 'text'>
/** Offsets in the text of a note, by name. Each name counts where it comes first. */
type Names = { labels: ReadonlyMap<string, number>; references: ReadonlyMap<string, number> }
export type Label = { name: string; at: number; note: Text }

// Code is not TeX, except in a math fence. Take it in one piece, up to its
// closing marks or the end of the note. A double backslash ends a row.
const fence =
  '^(?:[ \\t>]|[-*+][ \\t]|\\d+[.)][ \\t])*(`{3,}|~{3,})([^`\\n]*)\\n([^]*?)(?:^[ \\t>]*\\1|(?![^]))'
const code = '(`+)(?!`).*?[^`]\\4(?!`)'
const token = new RegExp(
  [fence, code, '\\\\\\\\', '\\\\label\\s*\\{' + labelPattern + '\\}', referencePattern].join('|'),
  'gm',
)

// Most notes have none. Looking first is faster.
const command = /\\(?:label|(?:eq)?ref)/
const none: Names = { labels: new Map(), references: new Map() }

/** Find the labels and references in a text. */
export function namesIn(text: string): Names {
  if (!command.test(text)) return none
  const labels = new Map<string, number>()
  const references = new Map<string, number>()
  function read(part: string, start: number) {
    for (const { index, 0: whole, 2: info, 3: inside, 5: label, 7: reference } of part.matchAll(token)) {
      const at = start + index
      if (info?.trim() === 'math') read(inside, at + whole.indexOf('\n') + 1)
      if (label && !labels.has(label)) labels.set(label, at)
      if (reference && !references.has(reference)) references.set(reference, at)
    }
  }
  read(text, 0)
  return { labels, references }
}

// Read a note again only after its text has changed.
const known = new WeakMap<Text, Names & { text: string }>()
function namesOf(note: Text) {
  let names = known.get(note)
  if (names?.text !== note.text) known.set(note, (names = { ...namesIn(note.text), text: note.text }))
  return names
}

/** Go through many notes in small steps, so that typing stays smooth. */
export async function* unhurried<T>(notes: Iterable<T>) {
  let start = performance.now()
  for (const note of notes) {
    yield note
    if (performance.now() - start < 8) continue
    await new Promise((resolve) => setTimeout(resolve, 0))
    start = performance.now()
  }
}

/** Read the notes ahead of time. Later, only those that have changed take time. */
export async function readAhead(notes: readonly Text[]) {
  for await (const note of unhurried(notes)) namesOf(note)
}

// The archive has the words of other notes once more, which must not count twice.
const isOther = (path: string, note: Text) => note.path !== path && !isArchive(note.path)

/** List the labels in the notes, except those of one note. */
export function labelsOutside(path: string, notes: readonly Text[]): Label[] {
  return notes.flatMap((note) =>
    !isOther(path, note) ? [] : Array.from(namesOf(note).labels, ([name, at]) => ({ name, at, note })),
  )
}

/** Find the notes that have these labels, except for one note. */
export function notesWithLabels<T extends Text>(
  names: readonly string[],
  path: string,
  notes: readonly T[],
) {
  const wanted = new Set(names)
  const found = new Map<string, T[]>()
  for (const note of wanted.size ? notes : []) {
    if (!isOther(path, note)) continue
    for (const name of namesOf(note).labels.keys()) {
      if (!wanted.has(name)) continue
      const others = found.get(name)
      if (others) others.push(note)
      else found.set(name, [note])
    }
  }
  return found
}

// TeX without the parts that only help to lay it out, and quotes without marks.
const plain = (line = '') =>
  line
    .replace(/^[\s>]+|\\(?:begin|end)\s*\{[^{}]*\}|\\label\s*\{[^{}]*\}|\$\$|\\[[\]\\]|&/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** What stands next to a label, or on a line close by if it stands alone. */
export function describeLabel({ note: { text }, at }: Pick<Label, 'note' | 'at'>) {
  const start = text.lastIndexOf('\n', at - 1) + 1
  const [line, ...after] = text.slice(start, start + 600).split('\n', 3)
  const above = text
    .slice(Math.max(0, start - 300), start)
    .split('\n')
    .at(-2)
  const next = () => after.map(plain).find(Boolean) ?? ''
  const own = plain(line)
  const [, kind, name] = /^\[!(\p{L}[^\]]*)\][-+]?\s*(.*)/u.exec(own) ?? []
  const found = kind
    ? kind[0].toUpperCase() + kind.slice(1) + (name ? ` (${name})` : '. ' + next())
    : own || next() || plain(above)
  return found.length > 48 ? found.slice(0, 47) + '…' : found
}
