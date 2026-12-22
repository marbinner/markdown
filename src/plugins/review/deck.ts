import { folderOf, type Moves } from '../../notebook/moves'
import { cardsIn, hash, type Card, type Found, type Identity } from './cards'
import { chosen, edit, entriesOf, type Changes, type Doc, type Entry } from './file'
import { addDays } from './schedule'

type Text = { path: string; text: string }
type Rules = ReadonlyMap<string, Entry>
/** A card with its line in Review.md. It has one once it was answered or chosen. */
export type Known = Card & { id: string; on: boolean; entry?: Entry }
export type Deck = {
  /** The file, with the present names and places of the cards. */
  doc: Doc
  cards: ReadonlyMap<string, Known>
  /** Entries of cards, notes and folders that are not there any more. */
  missing: readonly Entry[]
  rules: Rules
}

/** An empty path stands for the whole notebook. */
export const isFolder = (path: string) => !path || path.endsWith('/')

/** How many new cards to ask in a day. */
export const newPerDay = 10
/** How many days a line waits for a card that is gone. */
const patience = 30

type Placed = Identity & { place?: string }
// What tells that a card is the one in the file, from the surest sign to the
// weakest. An edit hardly ever changes both the name and the text at once.
const signs: ((card: Placed) => string | undefined)[] = [
  ({ path, kind, title, print }) => [path, kind, title, print].join('\n'),
  ({ path, kind, title }) => [path, kind, title].join('\n'),
  ({ path, print }) => print && [path, print].join('\n'),
  ({ path, title }) => [path, title].join('\n'),
  // In another note, both have to be the same.
  ({ kind, title, print }) => print && [kind, title, print].join('\n'),
  // Replacing a word everywhere or the agent can change both.
  ({ path, place }) => place && [path, place].join('\n'),
]
const nameOf = signs[0]

/** Find the cards of these entries. Each belongs to one entry. */
function match(
  entries: readonly Entry[],
  cards: readonly Card[],
  found: Map<Card, Entry>,
  before?: Deck,
) {
  let left = entries
  for (const sign of signs) {
    if (!left.length) break
    const free = new Map<string, Card[]>()
    for (const card of cards) {
      const key = found.has(card) ? '' : sign(card)
      if (!key) continue
      const others = free.get(key)
      if (others) others.push(card)
      else free.set(key, [card])
    }
    left = left.filter((entry) => {
      const key = sign({ ...entry, place: before?.cards.get(entry.id)?.place })
      const card = key && free.get(key)?.shift()
      if (card) found.set(card, entry)
      return !card
    })
  }
  return left
}

/** Whether a note or folder is in review. The closest choice counts. */
export function isChosen(rules: Rules, path: string) {
  for (let at = path; ; at = folderOf(at)) {
    const rule = rules.get(at)
    if (rule) return !!rule.on
    if (!at) return false
  }
}
export const rulesOf = (doc: Doc): Rules =>
  new Map(entriesOf(doc).flatMap((entry) => (entry.kind ? [] : [[entry.id, entry]])))

/** Read the cards of a note again only when its text has changed. */
export function cardReader() {
  const known = new Map<string, { text: string; found: Found }>()
  return (note: Text) => {
    const last = known.get(note.path)
    if (last?.text === note.text) return last.found
    const found = cardsIn(note)
    known.set(note.path, { text: note.text, found })
    return found
  }
}

/**
 * Bring the file and the notes together. The cards of the open note are there
 * even if it is not in review. `before` is what this found the last time.
 */
export function deckOf(
  doc: Doc,
  notes: readonly Text[],
  open: string,
  cardsOf: (note: Text) => Found,
  before?: Deck,
): Deck {
  const rules = rulesOf(doc)
  const entries = entriesOf(doc).filter(({ kind }) => kind)
  const mentioned = new Set(entries.map(({ path }) => path)).add(open)
  const [near, far] = [[], []] as [Text[], Text[]]
  for (const note of notes)
    (mentioned.has(note.path) || isChosen(rules, note.path) ? near : far).push(note)
  const cards = near.flatMap((note) => cardsOf(note).cards)
  const found = new Map<Card, Entry>()
  let lost = match(entries, cards, found, before)
  // A block can move to any note.
  if (lost.length) {
    const others = far.flatMap((note) => cardsOf(note).cards)
    lost = match(lost, others, found)
    cards.push(...others.filter((card) => found.has(card)))
  }

  const taken = new Set(entries.map(({ id }) => id))
  const changes = new Map<string, Entry>()
  const known = new Map<string, Known>()
  for (const card of cards) {
    const { path, kind, title, print } = card
    let entry = found.get(card)
    if (entry && (entry.gone || nameOf(entry) !== nameOf(card))) {
      entry = { ...entry, path, kind, title, print, gone: undefined }
      changes.set(entry.id, entry)
    }
    let id = entry?.id
    // The same on every device, so that two of them can meet the same new card.
    for (let n = 0; !id; n++) {
      const free = hash([path, kind, title, n].join('\n'))
      if (!taken.has(free)) taken.add((id = free))
    }
    known.set(id, { ...card, id, entry, on: entry?.on ?? isChosen(rules, path) })
  }
  const paths = new Set(notes.map(({ path }) => path))
  const there = (path: string) =>
    isFolder(path) ? notes.some((note) => note.path.startsWith(path)) : paths.has(path)
  const dead = [...rules.values()].filter(({ path }) => !there(path))
  return {
    doc: changes.size ? edit(doc, changes) : doc,
    cards: known,
    missing: [...lost, ...dead],
    rules,
  }
}

/** Note since when something is missing, and forget it after a while. */
export function tidy({ doc, missing }: Deck, day: string) {
  const changes = new Map<string, Entry | undefined>()
  for (const entry of missing) {
    if (!entry.gone) changes.set(entry.id, { ...entry, gone: day })
    else if (addDays(entry.gone, patience) <= day) changes.set(entry.id, undefined)
  }
  const back = [...rulesOf(doc).values()].filter((rule) => rule.gone && !missing.includes(rule))
  for (const rule of back) changes.set(rule.id, { ...rule, gone: undefined })
  return changes.size ? edit(doc, changes) : doc
}

/** The cards to ask on a day: those that are due, and some that are new. */
export function queueOf({ cards }: Deck, day: string, more = 0) {
  const on = [...cards.values()].filter((card) => card.on)
  // Those of the same day come in no particular order, which their ids are in.
  const key = ({ id, entry }: Known) => entry!.due + id
  const due = on
    .filter(({ entry }) => entry?.due && entry.due <= day)
    .sort((a, b) => (key(a) < key(b) ? -1 : 1))
  const begun = [...cards.values()].filter(({ entry }) => entry?.answers[0]?.day === day).length
  const fresh = newCards(on)
  const room = Math.max(0, newPerDay - begun) + more
  return { queue: [...due, ...fresh.slice(0, room)].map(({ id }) => id), waiting: fresh.length }
}

const byName = new Intl.Collator(undefined, { numeric: true })

/** Those that someone chose one by one come first, and the others as they stand in the notes. */
function newCards(on: Known[]) {
  const chosen = ({ entry }: Known) => (entry?.on ? 0 : 1)
  return on
    .filter(({ entry }) => !entry?.due)
    .sort((a, b) => chosen(a) - chosen(b) || byName.compare(a.path, b.path) || a.line - b.line)
}

/** The next day on which there is something to ask. */
export function nextDay({ cards }: Deck, day: string) {
  const days = [...cards.values()].flatMap(({ on, entry }) =>
    !on ? [] : !entry?.due || entry.due <= day ? addDays(day, 1) : entry.due,
  )
  return days.length ? days.reduce((a, b) => (a < b ? a : b)) : undefined
}

/**
 * Put a note or folder in review, or take it out. That also settles everything
 * inside it. Cards keep their answers.
 */
export function choose({ doc, rules }: Deck, path: string, on: boolean): Changes {
  const inside = (other: string) => other === path || (isFolder(path) && other.startsWith(path))
  const changes = new Map<string, Entry | undefined>()
  for (const entry of entriesOf(doc)) {
    if (!inside(entry.path)) continue
    if (entry.kind) {
      if (entry.on !== undefined) changes.set(entry.id, without(entry))
    } else changes.set(entry.id, undefined)
  }
  const others = new Map([...rules].filter(([id]) => !inside(id)))
  if (isChosen(others, path) !== on) changes.set(path, chosen(path, on))
  return changes
}

/** The entry without a choice of its own. Nothing is left of it if it has no answers either. */
function without(entry: Entry): Entry | undefined {
  return entry.due ? { ...entry, on: undefined } : undefined
}

/** Put a single card in review, or take it out. */
export function chooseCard({ rules }: Deck, card: Known, on: boolean): Changes {
  const entry = card.entry ?? entryOf(card)
  const next = isChosen(rules, card.path) === on ? without(entry) : { ...entry, on }
  return new Map([[card.id, next]])
}

export const entryOf = ({ id, path, kind, title, print, entry }: Known): Entry =>
  entry ?? { id, path, kind, title, print, answers: [] }

/** Where a folder is now, if nothing is left in the old one. */
function newFolder(path: string, moves: Moves, notes: readonly Text[]) {
  if (!path || notes.some((note) => note.path.startsWith(path))) return path
  for (const [from, to] of moves) {
    const rest = from.slice(path.length)
    if (from.startsWith(path) && to.endsWith('/' + rest)) return to.slice(0, -rest.length)
  }
  return path
}

/**
 * Follow notes that move, so that what is in review stays there. The links in
 * the file change by themselves, but only if someone wants that for all notes,
 * and never those to folders.
 */
export function follow(doc: Doc, moves: Moves, notes: readonly Text[]): Changes {
  const changes = new Map<string, Entry | undefined>()
  const before = rulesOf(doc)
  const after = new Map(before)
  // Folders come before what is inside.
  const entries = entriesOf(doc).sort((a, b) => a.path.length - b.path.length)
  for (const entry of entries) {
    const { id, path, kind, on } = entry
    const to = isFolder(path) ? newFolder(path, moves, notes) : (moves.get(path) ?? path)
    if (to === path) continue
    if (kind) {
      changes.set(id, { ...entry, path: to })
      continue
    }
    after.delete(id)
    const settled = after.has(to) || isChosen(after, to) === !!on
    const next = settled ? undefined : chosen(to, !!on)
    changes.set(id, next)
    if (next) after.set(to, next)
  }
  // A note that leaves a folder in review takes that along.
  for (const [from, to] of moves)
    if (isChosen(before, from) && !isChosen(after, to)) changes.set(to, chosen(to, true))
  return changes
}
