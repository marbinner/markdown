import { touch } from '../../core/config'
import type { PluginEditor } from '../../core/pluginEditor'
import { logProblem } from '../../core/problems'
import { lineFeeds, noteTitle } from '../../notebook/notebook'
import { icon, type Icon } from '../../ui/icons'
import type { Book } from './book'
import { entryOf, newPerDay, nextDay, queueOf, type Known } from './deck'
import { daysBetween, dueAfter, grades, today, type Grade } from './schedule'
import { capital, comeBack, count, span } from './words'
import './style.css'

/** How long answers may wait in memory, in milliseconds. */
const patience = 5 * 60 * 1000

function button(label: string, key: string, run: () => unknown, about = '') {
  const el = document.createElement('button')
  el.type = 'button'
  el.append(label)
  for (const [tag, text] of [
    ['small', about],
    ['kbd', touch() ? '' : key],
  ]) {
    if (!text) continue
    const extra = document.createElement(tag)
    extra.textContent = text
    el.append(extra)
  }
  if (key) el.setAttribute('aria-keyshortcuts', key)
  el.setAttribute(
    'aria-label',
    about ? `${label}, back ${about === 'soon' ? '' : 'in '}${about}` : label,
  )
  el.onclick = run
  return el
}
function tool(name: Icon, label: string, key: string, run: () => unknown) {
  const el = button('', '', run)
  el.append(icon(name))
  el.title = `${label} (${key})`
  el.setAttribute('aria-label', label)
  el.setAttribute('aria-keyshortcuts', key === 'Esc' ? 'Escape' : key)
  return el
}
/** A part of the page. It takes the focus when it appears, so that a screen reader reads it. */
function part(className: string, label = '') {
  const el = document.createElement('div')
  el.className = className
  el.tabIndex = -1
  if (label) {
    el.role = 'group'
    el.setAttribute('aria-label', label)
  }
  return el
}

/** Go to a new part. What was there stays in view if there is room. */
function bring(el: HTMLElement) {
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest' })
}

/** Say something in a drawing without any text or picture. */
function fill(drawn: HTMLElement, otherwise: string) {
  if (!drawn.textContent!.trim() && !drawn.querySelector('img, svg')) drawn.textContent = otherwise
}

/** The answer or the proof, which appears below the question. */
function backOf(label: string, drawn: HTMLElement, otherwise: string) {
  // The question has said the name already.
  const name = drawn.querySelector('.callout:not([data-kind="proof"]) > p > .callout-name')
  const line = name?.parentElement
  name?.remove()
  if (line && !line.childNodes.length) line.remove()
  fill(drawn, otherwise)
  const el = part('review-back', label)
  drawn.id = 'review-' + label.toLowerCase()
  el.setAttribute('aria-describedby', drawn.id)
  el.append(drawn)
  return el
}

/** Ask the cards that are due one after the other, in the whole window. */
export function review(editor: PluginEditor, book: Book, more: number, ended: () => void) {
  let { queue } = queueOf(book.current(), today(), more)
  const answers: { id: string; undo: () => void; queue: string[] }[] = []
  let card: Known | undefined
  /** Shows what comes next, by Space or its button. */
  let showMore: (() => unknown) | undefined
  /** The answer is there, and the card waits for a grade. */
  let grading = false
  let saved = Date.now()

  const root = document.createElement('div')
  const bar = document.createElement('div')
  const left = document.createElement('p')
  const page = document.createElement('div')
  const buttons = document.createElement('div')
  const undo = tool('Undo2', 'Take back the last answer', 'u', takeBack)
  const open = tool('Pencil', 'Open the note', 'e', openNote)
  root.id = 'review'
  bar.className = 'review-bar'
  left.id = 'review-left'
  page.className = 'review-page'
  buttons.className = 'review-buttons'
  bar.append(
    left,
    undo,
    open,
    tool('X', 'End the review', 'Esc', () => close()),
  )
  root.append(bar, page, buttons)
  const stop = new AbortController()
  const { signal } = stop
  // Keys work wherever the focus is.
  document.addEventListener('keydown', press, { signal })
  // Before the notebook puts away and syncs what is new.
  const early = { signal, capture: true }
  document.addEventListener('visibilitychange', () => document.hidden && save(), early)
  window.addEventListener('pagehide', save, early)
  const close = editor.dialog('Review', root, () => {
    stop.abort()
    save()
    ended()
  })
  next()

  function save() {
    book.save()
    saved = Date.now()
  }
  /** Draw a text, or nothing if that fails. */
  async function draw(...text: Parameters<PluginEditor['draw']>) {
    try {
      return await editor.draw(...text)
    } catch (error) {
      logProblem('A review card could not be drawn', error)
      return Object.assign(document.createElement('div'), { className: 'live-block' })
    }
  }

  function next() {
    const { cards } = book.current()
    // One can be gone in the meantime, for example after a sync.
    queue = queue.filter((id) => cards.has(id))
    card = cards.get(queue[0])
    showMore = undefined
    grading = false
    undo.disabled = !answers.length
    open.hidden = !card
    left.textContent = card ? queue.length + ' left' : ''
    if (card) void ask(card)
    else finish()
  }

  async function ask(asked: Known) {
    const { path, kind, title, line, proof } = asked
    const text = lineFeeds(editor.notes().find((note) => note.path === path)!.text)
    const about = document.createElement('p')
    about.id = 'review-about'
    if (kind !== 'card') {
      const word = document.createElement('b')
      word.textContent = capital(kind)
      about.append(word, ' ')
    }
    about.append(noteTitle(path))

    // In the note, the name stands inside a line, where these signs mean nothing.
    const name = { path: '', text: title.replace(/^(?=[#>+-])/, '\\') }
    const question = draw(name, { line: 0, endLine: 1 }, { beside: path })
    // In a long note this takes a moment, which is over when someone has thought about it.
    const answer = draw({ path, text }, { line, endLine: line + 1 })
    const front = await question
    if (card !== asked) return
    fill(front, title)
    front.classList.add('review-front')
    front.tabIndex = -1
    front.role = 'heading'
    front.ariaLevel = '3'
    front.setAttribute('aria-describedby', `${about.id} ${left.id}`)
    page.replaceChildren(about, front)
    page.scrollTop = 0
    const show = button('Show the answer', 'Space', () => showMore?.())
    show.className = 'accent'
    buttons.replaceChildren(show)
    front.focus({ preventScroll: true })

    showMore = async () => {
      showMore = undefined
      const drawn = await answer
      if (card !== asked) return
      const back = backOf('Answer', drawn, 'There is nothing below its name yet.')
      page.append(back)
      offerGrades(asked)
      bring(back)
      if (proof !== undefined)
        offerProof(asked, draw({ path, text }, { line: proof, endLine: proof + 1 }))
    }
  }
  function offerProof(asked: Known, drawing: Promise<HTMLElement>) {
    const show = button('Show the proof', 'Space', () => showMore?.())
    show.classList.add('outline')
    page.append(show)
    showMore = async () => {
      showMore = undefined
      const drawn = await drawing
      if (card !== asked) return
      const proof = backOf('Proof', drawn, 'Nothing written yet.')
      show.replaceWith(proof)
      bring(proof)
    }
  }
  function offerGrades(asked: Known) {
    const day = today()
    const before = entryOf(asked).answers
    grading = true
    buttons.replaceChildren(
      ...grades.map((grade, i) => {
        const days = daysBetween(day, dueAfter([...before, { day, grade }])!)
        return button(capital(grade), String(i + 1), () => give(grade), span(days))
      }),
    )
  }

  function give(grade: Grade) {
    if (!card || !grading) return
    const { id } = card
    // Sync can have brought an answer from another device since the card appeared.
    const now = book.current().cards.get(id)
    if (now) {
      const entry = entryOf(now)
      const given = [...entry.answers, { day: today(), grade }]
      const undo = book.change(new Map([[id, { ...entry, answers: given, due: dueAfter(given) }]]))
      answers.push({ id, undo, queue })
      queue = queue.slice(1)
      if (grade === 'again') queue.push(id)
      // So that little is lost if the computer stops.
      if (Date.now() - saved > patience) save()
    }
    next()
  }
  function takeBack() {
    const last = answers.pop()
    if (!last) return
    last.undo()
    queue = last.queue
    next()
  }
  function openNote() {
    if (!card) return
    const { path, line } = card
    close()
    editor.open(path, line + 1)
  }

  function finish() {
    save()
    const deck = book.current()
    const { waiting } = queueOf(deck, today())
    const done = part('review-end')
    const title = document.createElement('h3')
    const about = document.createElement('p')
    const seen = new Set(answers.map(({ id }) => id)).size
    title.textContent = 'That’s it for today'
    about.textContent = [
      seen && `You went through ${count(seen, 'card')}.`,
      comeBack(nextDay(deck, today())),
    ]
      .filter(Boolean)
      .join(' ')
    done.append(title, about)
    page.replaceChildren(done)
    const back = button('Back to your notes', '', () => close())
    back.className = 'accent'
    buttons.replaceChildren(back)
    if (waiting) {
      const amount = Math.min(waiting, newPerDay)
      const go = button(`${amount} more`, '', () => {
        ;({ queue } = queueOf(book.current(), today(), amount))
        next()
      })
      go.className = 'outline'
      back.before(go)
    }
    done.focus()
  }

  /** How far a key moves the page. Space reads a long answer to its end first. */
  function distance({ key, shiftKey }: KeyboardEvent) {
    const { scrollHeight, scrollTop, clientHeight } = page
    // Repeat a little, so that the eye finds its line again.
    const screen = clientHeight - 60
    if (key === ' ' && shiftKey) return -screen
    if (key === ' ') return grading && scrollHeight - scrollTop - clientHeight > 2 ? screen : 0
    return { j: 50, ArrowDown: 50, k: -50, ArrowUp: -50 }[key]
  }
  function press(event: KeyboardEvent) {
    const { key, target, repeat, ctrlKey, metaKey, altKey, isComposing } = event
    // The dialog closes a moment before it says so, and the next key is for the note.
    if (!root.closest('dialog')?.open) return
    if (ctrlKey || metaKey || altKey || isComposing) return
    // It presses the button that has the focus.
    if (key === ' ' && target instanceof HTMLButtonElement) return
    const way = distance(event)
    const grade = grades[Number(key) - 1]
    const run = way
      ? () => page.scrollBy(0, way)
      : grade
        ? () => give(grade)
        : { ' ': showMore, u: takeBack, e: openNote }[key]
    // Only the page goes on moving while a key is down.
    if (!run || (repeat && !way)) return
    event.preventDefault()
    void run()
  }
}
