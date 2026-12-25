import type { PluginEditor } from '../../core/pluginEditor'
import { streamPath } from '../../notebook/stream'
import { todaysNote } from '../daily'
import { noteTime, sinceTyped, timesWritten } from './page'

// The agent sorts the stream when someone asks for it, and by itself after
// messages that someone has dropped into it.

const listeners = new Set<() => void>()
/** How many sorts are under way or wait for the agent. */
let sorting = 0
/** Ends the sort that the agent is at work on. */
let stop: (() => void) | undefined
/** The lines that notes got since the page has loaded, without the signs in front of them. */
export const added = new Map<string, Set<string>>()
/** Those that nobody has looked at since. */
export const unseen = new Map<string, ReadonlySet<string>>()
/** What the page said when someone came to it with the key, or last had it sorted. */
let known = ''

/** Whether the agent is at work on the stream, or about to be. */
export const busy = () => sorting > 0
export const stopSort = () => stop
/** Hear when a sort begins or ends. */
export function watch(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function changed() {
  for (const listener of listeners) listener()
}

const textOf = (editor: PluginEditor) =>
  editor.notes().find(({ path }) => path === streamPath)?.text ?? ''
export const words = (editor: PluginEditor) => textOf(editor).trim()

/** Someone begins to write there, so what is there already is no news. */
export const arrive = (editor: PluginEditor) => void (known = words(editor))
/** Whether the stream says something that the agent has not heard of yet. */
export function hasNews(editor: PluginEditor) {
  const old = new Set(known.split('\n'))
  const now = words(editor)
  return !!now && (!sorting || now.split('\n').some((line) => !old.has(line)))
}

/** `calm` is for one that nobody has asked for, which only says what is worth knowing. */
export async function sort(editor: PluginEditor, calm = false) {
  if (!words(editor)) return editor.notify('There is nothing in the stream of thought to sort.')
  arrive(editor)
  const all = known
  let mine: typeof stop
  await editor.sort({
    calm,
    fallback: editor.settings.plugins.daily ? todaysNote(editor) : undefined,
    written: timesWritten(),
    show: () => void archive(editor, true),
    busy(on) {
      sorting += on ? 1 : -1
      // The next one may have begun already.
      if (!on && stop === mine) stop = undefined
      // A reload ends the sort a moment before the page goes away.
      if (!sorting && words(editor)) setTimeout(() => remember(sorting > 0), 500)
      else remember(sorting > 0)
      changed()
    },
    begin(end) {
      mine = stop = end
      changed()
    },
    ended(how) {
      const now = words(editor)
      // Someone may have sent another message in the meantime.
      if (how === 'stopped' || !now || (how === 'done' && all.includes(now))) setDue(false)
    },
    filed(lines) {
      for (const [path, news] of lines) {
        added.set(path, new Set([...(added.get(path) ?? []), ...news]))
        if (path !== editor.position().path)
          unseen.set(path, new Set([...(unseen.get(path) ?? []), ...news]))
      }
    },
  })
}

/** Open the archive where someone has left it, or show the `latest` thoughts. */
export async function archive(editor: PluginEditor, latest = false) {
  const { showArchive } = await import('./archive')
  showArchive(editor, { latest, watch, added, seen: (path) => void unseen.delete(path) })
}

const running = 'folio:sorting'
/** Remember for this window that the agent is at work, in case that ends with a reload. */
export function remember(on: boolean) {
  try {
    if (on) sessionStorage.setItem(running, 'on')
    else sessionStorage.removeItem(running)
  } catch {
    // Nobody hears of it then, and the thoughts are in the stream all the same.
  }
}
export function wasRunning() {
  try {
    return sessionStorage.getItem(running) === 'on'
  } catch {
    return false
  }
}

const due = () => 'folio:' + import.meta.env.BASE_URL + 'stream-due'
/** Whether messages wait to be sorted by themselves, such as those from a train without internet. */
export function isDue() {
  try {
    return localStorage.getItem(due()) !== null
  } catch {
    return false
  }
}
function setDue(on: boolean) {
  try {
    if (on) localStorage.setItem(due(), '')
    else localStorage.removeItem(due())
  } catch {
    // They then wait until someone sorts the stream.
  }
}

/** Put a message below what the stream says. Tells whether it is saved. */
export function addMessage(editor: PluginEditor, text: string) {
  const old = textOf(editor)
  // Someone may be in the middle of a line. Nothing in front of the cursor
  // changes then, so that the next words go where the last ones are.
  const above = isOnPage(editor) ? old : old.trimEnd()
  const all = (above || isOnPage(editor) ? above + '\n\n' : '') + text.trim() + '\n'
  noteTime(
    () => old,
    () => all,
  )
  setDue(true)
  return editor.save(streamPath, all)
}

/** Whether someone can type on the page right away. Without Vim, the mode is always “text”. */
const isOnPage = (editor: PluginEditor) =>
  editor.position().path === streamPath &&
  ['insert', 'text'].includes(editor.position().mode) &&
  editor.hasFocus()
/** How long someone who writes there can think about the next word. */
const pause = 20000
let later: ReturnType<typeof setTimeout> | undefined

/** Whoever has heard once why messages wait needs no more than a word. */
let told = false
/**
 * Sort messages that came into the stream, as soon as that works. `news` means
 * that someone has just sent one and wants to know what becomes of it.
 */
export async function sortMessages(editor: PluginEditor, news = false) {
  // What waits for the agent already takes this one along.
  if (!isDue() || sorting > 1) return
  if (!words(editor)) return setDue(false)
  const say = (...args: Parameters<PluginEditor['notify']>) => news && editor.notify(...args)
  clearTimeout(later)
  const rest = isOnPage(editor) ? pause - sinceTyped() : 0
  if (rest > 0) {
    later = setTimeout(() => void sortMessages(editor), rest)
    return say('Your message is in the stream. The agent sorts it when you stop writing.')
  }
  if (!navigator.onLine) return say('Saved. The agent sorts it when you are online again.')
  if (!(await editor.speech.ready())) {
    say(
      told
        ? 'Saved in the stream of thought.'
        : 'Saved in the stream of thought. With an OpenRouter key, the agent sorts it into your notes.',
      { label: 'Add key', run: () => editor.speech.askForKey(whyKey) },
    )
    told = true
    return
  }
  await sort(editor, true)
}
const whyKey =
  'With a key, the agent writes down your voice messages and sorts all messages into your notes. It gets their text, some whole notes, and the names and headings of others.'
