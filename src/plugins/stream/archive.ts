import { touch } from '../../core/config'
import type { PluginEditor } from '../../core/pluginEditor'
import { fittingPassages, sessions, type Session } from '../../notebook/archive'
import { resolveLink } from '../../notebook/links'
import { noteTitle } from '../../notebook/notebook'
import { clock, isArchive, isoDay, streamPath } from '../../notebook/stream'
import { isRecording } from '../../notebook/voice'
import { fold } from '../../search/words'
import { icon } from '../../ui/icons'
import { follow } from '../links/follow'
import { showPlayers } from '../voice/notes'
import { watchQueue } from '../voice/queue'
import type { Removed } from '../voice/remove'
import { voiceRow } from '../voice/row'
import { unwritten } from '../voice/unwritten'
import { linesAbout } from './filed'
import { lightUp } from './glow'
import './style.css'

/** How many are drawn at once. More follow while someone scrolls. */
const step = 12

// Making one of these takes far longer than using it.
const written = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(undefined, options)
  return (date: Date) => format.format(date)
}
const named = { weekday: 'long', day: 'numeric', month: 'long' } as const
const [thisYear, otherYear] = [written(named), written({ ...named, year: 'numeric' })]
const [fullDate, shortTime] = [written({ dateStyle: 'full' }), written({ timeStyle: 'short' })]

function dayName(date: Date) {
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (isoDay(date) === isoDay(now)) return 'Today'
  if (isoDay(date) === isoDay(yesterday)) return 'Yesterday'
  return (date.getFullYear() === now.getFullYear() ? thisYear : otherYear)(date)
}
// The data of a picture has almost every short word in it, and the name of a
// recording has many numbers.
const plain = (text: string) =>
  fold(text.replace(/\bdata:[^\s)]+|\([^\s()]*Recordings\/[^\s()]*\)/g, ''))
/** What someone can search for, with the many ways to write a date. */
function searchable({ text, day, date }: Session) {
  if (!day) return plain(text)
  const time = date ? [clock(date), shortTime(date)] : []
  return plain(text) + '\n' + fold([dayName(day), fullDate(day), isoDay(day), ...time].join(' '))
}
const wordsOf = (query: string) => fold(query).split(/\s+/).filter(Boolean)

/** Where a text has a word. The 20 in 2026 is not the 20 that someone looks for. */
function* placesOf(word: string, text: string) {
  const short = /^\d\d?$/.test(word)
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length))
    if (!short || !(/\d/.test(text[at - 1] ?? '') || /\d/.test(text[at + word.length] ?? ''))) yield at
}
const has = (text: string, word: string) => !placesOf(word, text).next().done

const found = 'stream-found'
/** Mark the words that someone looks for. Older browsers cannot do that. */
function markWords(root: HTMLElement, words: string[]) {
  if (!words.length || !globalThis.CSS?.highlights) return
  const marks = CSS.highlights.get(found) ?? new Highlight()
  CSS.highlights.set(found, marks)
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const node = texts.currentNode as Text
    if (node.parentElement?.closest('.katex, .voice-row')) continue
    const text = fold(node.data)
    for (const word of words)
      for (const at of placesOf(word, text)) {
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + word.length)
        marks.add(range)
      }
  }
}

function element(tag: string, className: string, ...content: (string | Node)[]) {
  const el = document.createElement(tag)
  el.className = className
  el.append(...content)
  return el
}
/** A button above some words that leads to their note. */
function opener(label: string, title: string, run: () => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'archive-time'
  el.title = title
  el.append(label, icon('ArrowUpRight'))
  el.setAttribute('aria-label', label === title ? label : `${label}, ${title.toLowerCase()}`)
  el.onclick = run
  return el
}

/** Where someone was when they followed a link, so that they can go on there. */
let place: { query: string; path: string; line: number; below: number } | undefined

type Options = {
  /** Someone wants to see what has just been sorted, not what they looked for before. */
  latest: boolean
  watch(listener: () => void): () => void
  /** The lines that notes got since the page has loaded. */
  added: ReadonlyMap<string, ReadonlySet<string>>
  /** Hears that someone looks at what is new in a note. */
  seen(path: string): void
}
/** Show everything that people wrote into the stream, in their own words, the latest first. */
export function showArchive(editor: PluginEditor, { latest, watch, added, seen }: Options) {
  let names: Set<string>
  let all: Session[]
  let waiting: string | undefined
  let texts: Map<Session, string>
  function load() {
    const notes = editor.notes()
    names = new Set(notes.map(({ path }) => path))
    all = sessions(notes.filter(({ path }) => isArchive(path)))
    waiting = notes.find(({ path }) => path === streamPath)?.text.trim()
    texts = new Map(all.map((session) => [session, searchable(session)]))
  }
  load()
  const root = element('div', '')
  root.id = 'stream-archive'
  const field = document.createElement('input')
  field.type = 'search'
  field.placeholder = 'Search your thoughts'
  field.setAttribute('aria-label', field.placeholder)
  const list = element('div', 'archive-list')
  // It is there all the time, so that screen readers say what it says.
  const status = element('div', 'sr-only')
  status.role = 'status'
  const closed = new AbortController()
  const close = editor.dialog('Stream archive', root, () => {
    closed.abort()
    more.disconnect()
    unwatch()
    hearing.forEach((off) => off())
    clearTimeout(renewing)
    // The message can wait below a window, but nobody could press its button there.
    if (removed) {
      const { message, undo } = removed
      editor.notify(message, { label: 'Undo', run: undo })
    }
    globalThis.CSS?.highlights?.delete(found)
  })
  const end = element('div', 'archive-end')
  let wanted: string[] = []
  let fitting = all!
  let left = fitting
  /** The day that the last one drawn is from. */
  let last: string | undefined

  /** The last recording that someone has deleted here, as long as nobody has taken that back. */
  let removed: Removed | undefined
  /** Know the notes as they are after that, but leave the list as it is. */
  function noteRemoved(now?: Removed) {
    removed = now
    load()
  }
  const unheard = unwritten(editor, (date) => dayName(date) + ', ' + shortTime(date), noteRemoved)

  /** Draw words. The links in there count from the note at `path`. */
  async function draw(path: string, text: string) {
    const into = element('div', 'archive-words')
    try {
      const lines = { line: 0, endLine: text.split('\n').length }
      into.append(await editor.draw({ path, text }, lines, { links: true }))
    } catch {
      into.append(text)
    }
    showPlayers(editor, into, path, (voice) => voiceRow(editor, voice, path, noteRemoved))
    // They stand below a day, which is a heading of the third level.
    for (const heading of into.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      heading.ariaLevel = String(Math.min(6, Number(heading.tagName[1]) + 3))
    for (const link of into.querySelectorAll<HTMLElement>('a[data-href]')) {
      // A line does not start with the dot between a note and its heading.
      const { firstChild: name } = link
      if (name instanceof Text) name.data = name.data.replace(' · ', '\u00a0· ')
      const to = resolveLink(path, link.dataset.href!)
      if (to && 'path' in to && !names.has(to.path) && !isRecording(to.path))
        link.replaceWith(link.textContent + ' (not there any more)')
    }
    markWords(into, wanted)
    return into
  }
  /** Close the window, and know where that was if someone comes back. */
  function leave(from?: Session) {
    const { offsetTop = 0 } = (from && entries.get(from)) ?? {}
    const below = list.scrollTop - offsetTop
    place = from && { query: field.value, path: from.path, line: lineOf(from), below }
    close()
  }
  /** Where it is now. A recording above it that someone has deleted took its lines along. */
  const lineOf = ({ path, text, line }: Session) =>
    (all.find((one) => one.path === path && one.text === text) ?? { line }).line
  function followLinks(el: HTMLElement, path: string, from?: Session) {
    el.addEventListener('click', ({ target }) => {
      const link = target instanceof Element && target.closest<HTMLElement>('a[data-href]')
      const to = link && resolveLink(path, link.dataset.href!)
      if (!to) return
      leave(from)
      const thought = link.closest('p')?.previousElementSibling
      if (!('path' in to) || !thought?.matches('blockquote')) return follow(editor, to)
      // Go to what the note says about it now, and not only to its heading.
      const { text = '' } = editor.notes().find((note) => note.path === to.path) ?? {}
      const lines = linesAbout(thought.textContent, text, to.heading, added.get(to.path))
      if (!lines.length) return follow(editor, to)
      seen(to.path)
      editor.open(to.path, lines[0] + 1)
      lightUp(lines)
    })
  }
  const entries = new Map<Session, HTMLElement>()
  const drawn = new Map<Session, Promise<unknown>>()
  function entry(session: Session) {
    const { path, date, text } = session
    const el = element('div', 'archive-entry')
    entries.set(session, el)
    const open = 'Open this note'
    el.append(
      opener(date ? shortTime(date) : open, open, () => {
        const line = lineOf(session)
        leave(session)
        editor.open(path, line + 1)
      }),
    )
    // Of a long session, someone who searches only wants the parts with these words.
    const some = wanted.length
      ? fittingPassages(session, (part) => wanted.some((word) => has(plain(part), word)))
      : []
    const words = draw(path, some.length ? some.join('\n\n') : text)
    drawn.set(
      session,
      words.then((words) => el.append(words)),
    )
    followLinks(el, path, session)
    return el
  }
  function showMore() {
    for (const session of left.slice(0, step)) {
      const title = session.day ? dayName(session.day) : noteTitle(session.path)
      if (title !== last) end.before(element('h3', '', title))
      last = title
      end.before(entry(session))
    }
    left = left.slice(step)
    // It only tells of a change, and the end may still be in view.
    more.unobserve(end)
    if (left.length) more.observe(end)
  }
  const more = new IntersectionObserver(
    (entries) => entries.some(({ isIntersecting }) => isIntersecting) && showMore(),
    { root: list, rootMargin: '600px' },
  )
  /** What has not moved into the archive yet is at the top, so that nothing seems lost. */
  function unsorted(text: string) {
    const title = 'Open the stream of thought'
    const el = element('div', 'archive-entry')
    el.append(
      opener('Not sorted yet', title, () => {
        leave()
        editor.open(streamPath)
      }),
    )
    // The words of an entry are a quote, too.
    void draw(streamPath, text.replace(/^/gm, '> ')).then((words) => el.append(words))
    followLinks(el, streamPath)
    return el
  }
  function search() {
    wanted = wordsOf(field.value)
    globalThis.CSS?.highlights?.delete(found)
    const fits = (text: string) => wanted.every((word) => has(text, word))
    left = fitting = all.filter((session) => fits(texts.get(session)!))
    last = undefined
    // Nobody can look for words that are still to come.
    if (!wanted.length) unheard.update()
    const top = [
      ...(!wanted.length && unheard.size ? [unheard.el] : []),
      ...(waiting && fits(plain(waiting)) ? [unsorted(waiting)] : []),
    ]
    const none = top.length || left.length ? [] : nothing()
    list.replaceChildren(...top, ...none, end)
    const says = none.length && wanted.length ? nowhere : ''
    if (status.textContent !== says) status.textContent = says
    list.scrollTop = 0
    showMore()
  }
  const nowhere = 'Nothing you wrote has all of these words.'
  function nothing() {
    if (wanted.length) return [element('p', '', nowhere)]
    const text =
      'Nothing is here yet. When the agent has sorted your stream of thought into your notes, your own words are kept here.'
    const start = document.createElement('button')
    start.type = 'button'
    start.className = 'primary'
    start.append('Write something down')
    start.onclick = write
    return [element('div', 'archive-none', element('p', '', text), start)]
  }
  /** Go on where someone has left. */
  async function goBack({ path, line, below }: NonNullable<typeof place>) {
    const session = fitting.find((one) => one.path === path && one.line === line)
    if (!session) return
    while (!drawn.has(session) && left.length) showMore()
    await Promise.all(drawn.values())
    list.scrollTop = entries.get(session)!.offsetTop + below
  }
  // The agent may be done while someone looks. Whoever reads further down is not disturbed.
  const unwatch = watch(() => {
    if (list.scrollTop <= 40) drawAnew()
  })
  function drawAnew() {
    const focused = list.contains(document.activeElement)
    load()
    search()
    // The focus would go away with what it was on.
    if (focused) (field.isConnected ? field : list.querySelector('button'))?.focus()
  }
  // Recordings come, and someone writes them down. The words then stand below.
  let renewing = 0
  let late = false
  const soon = () => {
    clearTimeout(renewing)
    renewing = window.setTimeout(renew, 200)
  }
  const hearing = [editor.recordings.watch(soon), watchQueue(soon)]
  function renew() {
    late = list.scrollTop > 40
    if (late) return
    if (wanted.length) return load()
    const before = unheard.size
    if (unheard.update() || !before !== !unheard.size) drawAnew()
  }
  list.onscroll = () => late && renew()
  // They are there a moment after the page has loaded.
  void editor.recordings.ready().then(renew, () => {})

  /** Go to the page from which all of this comes. */
  function write() {
    leave()
    if (editor.position().path === streamPath) editor.writeOn()
    else editor.run('stream')
  }
  /** Whoever opens the archive to read can scroll right away, with the cursor in the search field. */
  function onFieldKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const page = list.clientHeight - 80
    const by = { ArrowDown: 40, ArrowUp: -40, PageDown: page, PageUp: -page }[event.key]
    if (by) list.scrollBy(0, by)
    else if (event.key === 'Tab' && list.scrollTop > 0) {
      const { top } = list.getBoundingClientRect()
      const next = [...list.querySelectorAll<HTMLElement>('button, a[data-href]')].find(
        (el) => el.getBoundingClientRect().top >= top + 40,
      )
      if (!next) return
      next.focus()
    } else return
    event.preventDefault()
  }
  // The key of the page works in here, too.
  function onKey(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'j' || event.repeat) return
    event.preventDefault()
    write()
  }
  field.oninput = search
  field.onkeydown = onFieldKey
  if (all!.length || waiting!) root.append(field)
  root.append(list, status)
  root.closest('dialog')?.addEventListener('keydown', onKey, { signal: closed.signal })
  const old = latest ? undefined : place
  place = undefined
  field.value = old?.query ?? ''
  search()
  if (old) void goBack(old)
  if (touch()) return
  field.focus()
  field.select()
}
