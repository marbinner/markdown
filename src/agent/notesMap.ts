import { lineFeeds, visibleNotes, type Note } from '../notebook/notebook.ts'
import { isArchive, streamPath } from '../notebook/stream.ts'
import { fold } from '../search/words.ts'
import { isCommon } from './commonWords.ts'
import { sectionsOf } from './filing.ts'
import { withoutImages } from './images.ts'
import { guidancePath } from './instructions.ts'

/** Notes that people keep for something else than their thoughts. The review plugin writes its own. */
export const isApart = (path: string) =>
  path === streamPath ||
  isArchive(path) ||
  path === guidancePath ||
  /^(?:(?:Prompts|Templates)\/|(?:Macros|Review)\.md$)/i.test(path)

const words = (text: string) => new Set(fold(text).match(/[\p{L}\d]{3,}/gu))
/** The words that a thought has in common with a note count more if few notes have them. */
function rank(notes: Note[], stream: string, recent: readonly string[]) {
  const wanted = words(stream)
  const read = notes.map((note) => ({
    note,
    text: words(withoutImages(note.text)),
    names: words(
      note.path.replace(/\.md$/i, '') + '\n' + (note.text.match(/^#{1,6}\s.*$/gm)?.join('\n') ?? ''),
    ),
    score: 0,
  }))
  for (const word of wanted) {
    if (isCommon(word)) continue
    const having = read.filter(({ text, names }) => text.has(word) || names.has(word))
    // Every note has words such as “the”.
    if (having.length > 3 && having.length > notes.length / 3) continue
    const rare = Math.log(1 + notes.length / having.length)
    for (const entry of having) entry.score += rare * (entry.names.has(word) ? 3 : 1)
  }
  const place = new Map(recent.map((path, i) => [path, i]))
  const age = ({ path }: Note) => place.get(path) ?? Infinity
  return read
    .sort((a, b) => b.score - a.score || (age(a.note) < age(b.note) ? -1 : 1))
    .map(({ note, score }) => ({ note, score }))
}

const most = { note: 6000, notes: 24000, others: 9000, small: 30, list: 9000 }

/**
 * What the agent has to know of the notebook to find the right places: the
 * notes that some words are likely about, and the names and headings of others.
 */
export function mapNotes(
  notes: ReadonlyMap<string, Note>,
  stream: string,
  recent: readonly string[] = [],
  skip = '',
) {
  const all = visibleNotes(notes).filter(
    ({ path, example }) => !isApart(path) && path !== skip && !example,
  )
  const ranked = rank(all, stream, recent)
  const shown = new Map<string, string>()
  let size = 0
  for (const { note, score } of ranked) {
    const text = withoutImages(lineFeeds(note.text)).trimEnd()
    if (!score && all.length > most.small) break
    // A small notebook goes along as a whole.
    if (text.length > most.note || size + text.length > (score ? most.notes : most.others)) continue
    size += text.length
    shown.set(note.path, text)
  }
  const rows: string[] = []
  let length = 0
  const others = ranked.filter(({ note }) => !shown.has(note.path))
  for (const { note } of others) {
    const sections = sectionsOf(lineFeeds(note.text)).join(' | ')
    // The names alone still help, long after there is no more room for headings.
    const row =
      '- ' + note.path + (sections && length < most.list / 2 ? ': ' + sections.slice(0, 400) : '')
    length += row.length + 1
    if (length > most.list) break
    rows.push(row)
  }
  const parts = [...shown].map(([path, text]) => `<note path="${path}">\n${text}\n</note>`)
  if (parts.length) parts.unshift('What some of the notes say, the most likely ones first:')
  if (rows.length)
    parts.push(
      (parts.length ? 'Other notes' : 'The notes') + ', with their headings:\n' + rows.join('\n'),
    )
  if (rows.length < others.length)
    parts.push(`There are ${others.length - rows.length} more notes. Look for them with grep and find.`)
  if (!all.length) parts.push('The notebook has no other notes yet.')
  return { text: parts.join('\n\n'), shown: [...shown.keys()] }
}
