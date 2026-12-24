import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { folderOf } from '../../notebook/moves'
import { isArchive } from '../../notebook/stream'
import { reviewBook, type Book } from './book'
import { choose, chooseCard, isChosen, isFolder, newPerDay, nextDay, queueOf } from './deck'
import { brokenLines, entriesOf, file, isFile, type Changes } from './file'
import { today } from './schedule'
import { review } from './session'
import { comeBack, count } from './words'

/** Missing while the plugin is off. */
let book: Book | undefined
let editor: PluginEditor

const isIn = (place: string, path: string) => (isFolder(place) ? path.startsWith(place) : path === place)
const pathHere = () => editor.position().path
const inReview = (path: string) => !!book && isChosen(book.current().rules, path)

/** The card that the cursor is in. */
function cardHere() {
  if (!book) return undefined
  const { path, line } = editor.position()
  return [...book.current().cards.values()].find(
    (card) => card.path === path && card.line < line && line <= card.endLine,
  )
}

/** What a button in a message does. The message can outlast the plugin, which then leaves the file alone. */
const button = (label: string, own: Book, action: () => void) => ({
  label,
  run() {
    if (book === own) action()
  },
})
/** Change what is in review and tell about it, with a way back. */
function change(changes: Changes, tell: () => string) {
  if (!book) return
  const { current, save } = book
  const first = !entriesOf(current().doc).length
  const undo = book.change(changes)
  save()
  editor.notify(
    tell() + (first ? ' Start with the command “Review your cards”.' : ''),
    button('Undo', book, () => {
      undo()
      save()
    }),
  )
}

/** Put a note or a folder in review, or take it out. */
function toggle(place: string, name: string) {
  if (!book) return
  const { cardsOf, current } = book
  const on = !inReview(place)
  const found = editor
    .notes()
    .flatMap((note) => (isIn(place, note.path) && !isArchive(note.path) ? cardsOf(note) : []))
  const unnamed = found.reduce((sum, note) => sum + note.unnamed, 0)
  const left = unnamed ? ` ${count(unnamed, 'block')} without a name can’t be asked.` : ''
  if (on && !found.some(({ cards }) => cards.length))
    return editor.notify(
      `${name} has nothing to review yet.${left} Give a definition or a theorem a name, or write > [!card] and a question.`,
    )
  change(choose(current(), place, on), () => {
    if (!on) return `${name} is out of review. Your answers are kept.`
    const cards = [...current().cards.values()].filter((card) => card.on && isIn(place, card.path))
    return `${name} is in review, with ${count(cards.length, 'card')}.${left}`
  })
}
function toggleFolder() {
  const folder = folderOf(pathHere())
  toggle(folder, folder ? `The folder ${folder.slice(0, -1)}` : 'Your notebook')
}
function toggleBlock() {
  const card = cardHere()
  if (!book || !card)
    return editor.notify('Place the cursor in a definition, a theorem or a similar block with a name.')
  const on = !card.on
  change(chooseCard(book.current(), card, on), () =>
    on ? `“${card.title}” is in review.` : `“${card.title}” is out of review. Your answers are kept.`,
  )
}

/** Lines of Review.md that someone has heard about already. */
const told = new Set<string>()
/** Tell about lines that make no sense. They stay as they are, but someone has to know. */
function tellBroken() {
  const lines = book ? brokenLines(book.current().doc).filter(({ text }) => !told.has(text)) : []
  const [first] = lines
  if (!first) return false
  for (const { text } of lines) told.add(text)
  const others = lines.length > 1 ? ` and ${count(lines.length - 1, 'other')}` : ''
  editor.notify(`Line ${first.line}${others} of ${file} can’t be read, so it does not count.`, {
    label: 'Show',
    run: () => editor.open(file, first.line),
  })
  return true
}

function start(more = 0) {
  if (!book) return
  const deck = book.current()
  const { queue, waiting } = queueOf(deck, today(), more)
  if (queue.length) return review(editor, book, more, tellBroken)
  if (tellBroken()) return
  const next = nextDay(deck, today())
  if (!next) return tellEmpty(book)
  editor.notify(
    `Nothing left for today. ${comeBack(next)}`,
    waiting ? { label: `${Math.min(waiting, newPerDay)} more`, run: () => start(newPerDay) } : undefined,
  )
}
/** Nothing is in review, or the file that says so has another name. */
function tellEmpty(book: Book) {
  const path = pathHere()
  const moved = editor.notes().find(({ path, text }) => path !== file && isFile(text))
  if (moved)
    editor.notify(`Your cards are in ${moved.path}. Call it ${file} again to go on.`, {
      label: 'Show',
      run: () => editor.open(moved.path),
    })
  else if (book.cardsOf({ path, text: editor.text() }).cards.length)
    editor.notify(
      'Nothing is in review. Choose what you want to be asked.',
      button('Add this note', book, () => {
        book.change(choose(book.current(), path, true))
        book.save()
        start()
      }),
    )
  else
    editor.notify(
      'Nothing is in review. Open a note with definitions or theorems and choose “Add this note to review”.',
    )
}

const actions: Record<string, () => void> = {
  note: () => toggle(pathHere(), 'This note'),
  block: toggleBlock,
  folder: toggleFolder,
  card() {
    const question = '> [!card] '
    editor.insertBlock(question + '\n> \n', question.length)
  },
}

export const reviews: Plugin = {
  id: 'review',
  label: 'Review cards',
  description: `Asks you the definitions and theorems of the notes you choose, just before you forget them. Your answers are in ${file}.`,
  commands: {
    review: {
      get label() {
        const due = book ? queueOf(book.current(), today()).queue.length : 0
        return 'Review your cards' + (due ? ` (${due} due)` : '')
      },
      leader: 'q',
      phrases:
        'flashcards, spaced repetition, quiz me, practice, learn, memorize, remember theorems, study, anki, start review',
      run(_, argument) {
        if (!argument) start()
        else if (Object.hasOwn(actions, argument)) actions[argument]()
        else editor.notify('Use :review alone, or with note, block, folder or card.')
      },
    },
    'review note': {
      get label() {
        return book && inReview(pathHere()) ? 'Take this note out of review' : 'Add this note to review'
      },
      phrases: 'make flashcards from this note, learn this note, stop reviewing this note',
      run: actions.note,
    },
    'review block': {
      get label() {
        return cardHere()?.on ? 'Take this block out of review' : 'Add this block to review'
      },
      phrases: 'make a flashcard, learn this theorem, review this definition, stop asking this card',
      run: actions.block,
    },
    'review folder': {
      get label() {
        const place = book && !folderOf(pathHere()) ? 'all notes' : 'this folder'
        return book && inReview(folderOf(pathHere()))
          ? `Take ${place} out of review`
          : `Add ${place} to review`
      },
      phrases:
        'learn this folder, review all notes, review the whole notebook, stop reviewing this folder',
      run: actions.folder,
    },
    'review card': {
      label: 'Write a review card',
      phrases: 'new flashcard, write a flashcard, insert card, add question and answer',
      run: actions.card,
    },
  },
  start(own) {
    editor = own
    book = reviewBook(editor)
    return () => {
      book?.stop()
      book = undefined
    }
  },
}
