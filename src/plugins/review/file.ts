import { relativePath, resolveLink } from '../../notebook/links'
import { lineFeeds, noteTitle } from '../../notebook/notebook'
import { kinds, type Identity } from './cards'
import { dueAfter, grades, isDay, type Answer, type Grade } from './schedule'

// Review.md holds what is in review and every answer, one line for each note,
// folder and card. Whatever else is in the note stays as it is.

export const file = 'Review.md'

/** A line of Review.md. Notes and folders have no kind, and their path is their id. */
export type Entry = Identity & {
  /** Names a card for good, whatever happens to its text and its place. */
  id: string
  /** In review or not. Without a choice of its own, it goes with its note or folder. */
  on?: boolean
  due?: string
  answers: readonly Answer[]
  /** The day on which it was missing for the first time. */
  gone?: string
}
export type Doc = readonly (string | Entry)[]
/** New versions of some lines by their id, or nothing for those to leave out. */
export type Changes = ReadonlyMap<string, Entry | undefined>

const headings = { notes: '## In review', cards: '## Cards' }
export const newFile = [
  '# Review',
  'What you review, with your answers and the day on which each card comes back. A ticked box is in review, and an empty one is not. The rest goes with its note. Start with the command “Review your cards”.',
  headings.notes,
  headings.cards,
]
  .join('\n\n')
  .concat('\n')

const all = 'all cards'
const code = '[a-z\\d]{7}'
const pattern = new RegExp(
  `^[-*+] (?:\\[([ xX])\\] )?\\[(.*)\\]\\((\\S*) "(?:${all}|(${code})(?: (${code}))?)"\\)((?: · .*)?)$`,
)
/** Something in a list that this plugin seems to have written. */
const similar = new RegExp(
  `^\\s*[-*+] .*(?: · (?:due|${[...kinds].join('|')})|"${all}"|"${code}(?: ${code})?")`,
)

/** Read answers as in `2026-12-22 again good, 2026-12-25 good`. */
function readAnswers(text: string): Answer[] | undefined {
  const answers: Answer[] = []
  for (const part of text.split(', ')) {
    const [day, ...words] = part.split(' ')
    if (!isDay(day) || !words.length) return undefined
    for (const word of words) {
      if (!grades.includes(word as Grade)) return undefined
      answers.push({ day, grade: word as Grade })
    }
  }
  return answers
}

export function readLine(line: string): Entry | undefined {
  const [whole, box, title, address, id, print = '', rest] = pattern.exec(line.trimEnd()) ?? []
  const target = whole && resolveLink(file, address)
  if (!target || 'url' in target) return undefined
  const { path } = target
  const entry: Entry = { id: id ?? path, path, title, kind: '', print, answers: [] }
  if (box) entry.on = box !== ' '
  const parts = rest.split(' · ').slice(1)
  if (id) entry.kind = parts.shift() ?? ''
  // A card has a kind, and a note or folder only counts with a choice.
  if (id ? !kinds.has(entry.kind) : entry.on === undefined) return undefined
  for (const part of parts) {
    const [, word, day] = /^(due|gone) (\S+)$/.exec(part) ?? []
    const answers = word ? undefined : readAnswers(part)
    if (answers) entry.answers = answers
    else if (isDay(day ?? '')) entry[word as 'due' | 'gone'] = day
    else return undefined
  }
  return entry
}

function writeAnswers(answers: readonly Answer[]) {
  const days: string[] = []
  answers.forEach(({ day, grade }, i) => {
    if (i && answers[i - 1].day === day) days[days.length - 1] += ' ' + grade
    else days.push(day + ' ' + grade)
  })
  return days.join(', ')
}

export function writeLine({ id, on, path, title, kind, print, due, answers, gone }: Entry) {
  const box = on === undefined ? '' : on ? '[x] ' : '[ ] '
  const codes = kind ? (print ? id + ' ' + print : id) : all
  const link = `[${title}](${relativePath(file, path) || './'} "${codes}")`
  const parts = [kind, due && 'due ' + due, writeAnswers(answers), gone && 'gone ' + gone]
  return `- ${box}${[link, ...parts].filter(Boolean).join(' · ')}`
}

/** The entry of a whole note or folder. */
export const chosen = (path: string, on: boolean): Entry => ({
  id: path,
  path,
  title: path.endsWith('/') ? path.slice(0, -1) : path ? noteTitle(path) : 'All notes',
  kind: '',
  print: '',
  on,
  answers: [],
})

export function read(text: string): Doc {
  const doc = lineFeeds(text)
    .split('\n')
    .map((line) => readLine(line) ?? line)
  // Someone may have copied a line. One card has one schedule.
  const known = new Map<string, Entry>()
  for (const line of doc) {
    if (typeof line === 'string') continue
    const first = known.get(line.id)
    known.set(line.id, first ? blend(undefined, first, line) : line)
  }
  return known.size === entriesOf(doc).length ? doc : edit(doc, known)
}
export const write = (doc: Doc) =>
  doc.map((line) => (typeof line === 'string' ? line : writeLine(line))).join('\n')

export const entriesOf = (doc: Doc) => doc.filter((line) => typeof line !== 'string')

/** Whether a text is that of Review.md, perhaps in a note with another name. */
export const isFile = (text: string) => text.includes(headings.notes) && entriesOf(read(text)).length > 0

/** Lines that look like those of this plugin, but make no sense. They count from 1. */
export const brokenLines = (doc: Doc) =>
  doc.flatMap((text, i) => (typeof text === 'string' && similar.test(text) ? { text, line: i + 1 } : []))

/** Change some entries. New ones go below the others of their sort. */
export function edit(doc: Doc, changes: Changes): Doc {
  const left = new Map(changes)
  const seen = new Set<string>()
  const lines = doc.flatMap((line) => {
    if (typeof line === 'string' || !changes.has(line.id)) return [line]
    left.delete(line.id)
    const next = changes.get(line.id)
    if (!next || seen.has(next.id)) return []
    seen.add(next.id)
    return [next]
  })
  const fresh = [...left.values()].filter((entry) => entry !== undefined)
  for (const [heading, isCard] of [
    [headings.notes, false],
    [headings.cards, true],
  ] as const) {
    const added = fresh.filter(({ kind }) => !!kind === isCard)
    if (!added.length) continue
    const last = lines.findLastIndex((line) => typeof line !== 'string' && !!line.kind === isCard)
    if (last >= 0) {
      lines.splice(last + 1, 0, ...added)
      continue
    }
    if (!lines.includes(heading)) lines.push(...(lines.at(-1) === '' ? [] : ['']), heading)
    const at = lines.lastIndexOf(heading) + 1
    // Keep one blank line on both sides, however often someone adds and removes.
    if (lines[at] !== '') lines.splice(at, 0, '')
    lines.splice(at + 1, 0, ...added, ...(lines[at + 1] === '' ? [] : ['']))
  }
  return lines
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The answers without some others, each of which takes away one. */
function without(answers: readonly Answer[], others: readonly Answer[] = []) {
  const left = [...others]
  return answers.filter((answer) => {
    const at = left.findIndex((other) => same(answer, other))
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
}

/**
 * Combine two versions of an entry. New answers from both count. The same grade
 * on the same day in both counts once, since one can be a copy of the other,
 * for example after an upload whose reply got lost.
 */
function blend(before: Entry | undefined, mine: Entry, theirs: Entry): Entry {
  const changed = (key: keyof Entry) => !same(before?.[key], mine[key])
  const result = { ...theirs }
  const take = <K extends keyof Entry>(key: K) => changed(key) && (result[key] = mine[key])
  for (const key of ['title', 'path', 'kind', 'print', 'on', 'due', 'gone'] as const) take(key)
  if (!changed('answers')) return result
  const others = without(
    without(theirs.answers, before?.answers),
    without(mine.answers, before?.answers),
  )
  const answers = [...mine.answers, ...others].sort((a, b) => a.day.localeCompare(b.day))
  return { ...result, answers, due: others.length ? dueAfter(answers) : mine.due }
}

/**
 * Take what changed in the entries between two versions over to a third one.
 * The first is missing if they have nothing in common.
 */
export function carry(before: Doc | undefined, mine: Doc, theirs: Doc): Doc {
  const index = (doc: Doc = []) => new Map(entriesOf(doc).map((entry) => [entry.id, entry]))
  const [old, ours, others] = [before, mine, theirs].map(index)
  const changes = new Map<string, Entry | undefined>()
  /** Someone has answered or chosen it, which counts more than a new title. */
  const decided = (a: Entry, b: Entry) => !same([a.on, a.due, a.answers], [b.on, b.due, b.answers])
  for (const [id, entry] of ours) {
    const origin = old.get(id)
    const other = others.get(id)
    if (other) {
      if (!same(entry, other) && !same(entry, origin)) changes.set(id, blend(origin, entry, other))
    } else if (!origin || decided(origin, entry)) changes.set(id, entry)
  }
  for (const [id, entry] of others) {
    const origin = old.get(id)
    if (origin && !ours.has(id) && !decided(origin, entry)) changes.set(id, undefined)
  }
  return changes.size ? edit(theirs, changes) : theirs
}

/**
 * Combine the versions of two devices for sync. Leaves it to a person if both
 * have changed the text around the entries.
 */
export function combine(original: string | undefined, mine: string, theirs: string) {
  const before = original === undefined ? undefined : read(original)
  const [ours, others] = [read(mine), read(theirs)]
  const words = (doc: Doc = []) => doc.filter((line) => typeof line === 'string' && line.trim())
  if (same(words(ours), words(others)) || same(words(ours), words(before)))
    return write(carry(before, ours, others))
  return same(words(others), words(before)) ? write(carry(before, others, ours)) : undefined
}
