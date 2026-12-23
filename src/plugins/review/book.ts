import type { PluginEditor } from '../../core/pluginEditor'
import { lineFeeds } from '../../notebook/notebook'
import type { Identity } from './cards'
import { cardReader, deckOf, follow, tidy, type Deck } from './deck'
import {
  carry,
  combine,
  edit,
  entriesOf,
  file,
  newFile,
  read,
  write,
  type Changes,
  type Doc,
} from './file'
import { today } from './schedule'

export type Book = ReturnType<typeof reviewBook>

const name = ({ path, kind, title }: Identity) => [path, kind, title].join('\n')

/** Whether some cards have another name or place than in an older version of the file. */
function renamed(before: Doc, after: Doc) {
  const names = new Map(entriesOf(before).map((entry) => [entry.id, name(entry)]))
  return entriesOf(after).some((entry) => names.has(entry.id) && names.get(entry.id) !== name(entry))
}

/**
 * Keeps Review.md in memory, together with the cards of the notes. What changes
 * here is saved in one go, so that a review doesn't end up as many versions.
 */
export function reviewBook(editor: PluginEditor) {
  const cardsOf = cardReader()
  /** The file as it was read or saved last, as text and line by line, and the same with later changes. */
  let text = newFile
  let saved = read(text)
  let doc = saved
  /** What is in review now, or a moment ago if the notes have changed since. */
  let deck: Deck | undefined
  let fresh = false

  /** Take over what sync, another window or the person has changed in the file. */
  function load() {
    const now = lineFeeds(editor.notes().find(({ path }) => path === file)?.text ?? newFile)
    if (now === text) return
    const next = read(now)
    doc = carry(saved, doc, next)
    text = now
    saved = next
  }
  function current() {
    if (deck && fresh) return deck
    load()
    const others = editor.notes().filter(({ path }) => path !== file)
    deck = deckOf(doc, others, editor.position().path, cardsOf, deck)
    doc = deck.doc
    fresh = true
    return deck
  }
  /** Returns a function that takes the changes back and keeps what came after them. */
  function change(changes: Changes) {
    const before = current().doc
    const after = edit(before, changes)
    doc = after
    fresh = false
    return () => {
      doc = carry(after, before, current().doc)
      fresh = false
    }
  }
  function save() {
    doc = tidy(current(), today())
    fresh = false
    const next = write(doc)
    if (next === text) return
    text = next
    saved = read(next)
    editor.save(file, next)
  }

  // Cards are known by their names and their texts. Look again soon after an
  // edit, so that both can change one after the other.
  let timer = 0
  let edited = false
  function look() {
    timer = 0
    if (!editor.notes().some(({ path }) => path === file)) return
    current()
    // Other devices do the same for their own edits.
    if (edited && renamed(saved, doc)) save()
    edited = false
  }
  const forget = () => (fresh = false)
  editor.on('document.changed', ({ path, origin }) => {
    forget()
    edited ||= origin !== 'external' && path !== file
  })
  editor.on('note.opened', forget)
  editor.on('note.persisted', () => {
    forget()
    timer ||= window.setTimeout(look, 1000)
  })
  editor.on('notes.moved', ({ moves }) => {
    load()
    // Before looking for the cards, since two notes can have the same ones.
    doc = edit(doc, follow(doc, new Map(moves), editor.notes()))
    forget()
    save()
  })
  editor.combine(file, combine)
  timer = window.setTimeout(look, 1000)

  return {
    cardsOf,
    /** The cards as they are now. */
    current,
    change,
    save,
    stop: () => clearTimeout(timer),
  }
}
