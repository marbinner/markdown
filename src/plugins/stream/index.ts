import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { touch } from '../../core/config'
import { streamPath } from '../../notebook/stream'
import { todaysNote } from '../daily'
import { glow, lightUp } from './glow'
import { lastWritten, streamPage } from './page'
import './style.css'

const invitation = () =>
  'Write whatever comes to mind, in any order. The agent then puts each thought into the note where it belongs.' +
  (touch() ? '' : ' Press Ctrl J when you are done.')

const listeners = new Set<() => void>()
/** How many sorts are under way or wait for the agent. */
let sorting = 0
/** Ends the sort that the agent is at work on. */
let stop: (() => void) | undefined
/** The lines that notes got since the page has loaded, without the signs in front of them. */
const added = new Map<string, Set<string>>()
/** Those that nobody has looked at since. */
const unseen = new Map<string, ReadonlySet<string>>()
/** Someone leaves the page with the key, so nobody has to remind them. */
let leaving = false
/** What the page said when someone came to it with the key, or last had it sorted. */
let arrived = ''
/** Someone read or wrote in a note, and wants to go on with that afterwards. */
let before: 'reading' | 'writing' | undefined

const words = (editor: PluginEditor) =>
  editor
    .notes()
    .find(({ path }) => path === streamPath)
    ?.text.trim() ?? ''

async function sort(editor: PluginEditor) {
  if (!words(editor)) return editor.notify('There is nothing in the stream of thought to sort.')
  arrived = words(editor)
  let mine: typeof stop
  await editor.sort({
    fallback: editor.settings.plugins.daily ? todaysNote(editor) : undefined,
    written: lastWritten(arrived),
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
async function archive(editor: PluginEditor, latest = false) {
  const { showArchive } = await import('./archive')
  showArchive(editor, { latest, watch, added, seen: (path) => void unseen.delete(path) })
}
function changed() {
  for (const listener of listeners) listener()
}
const running = 'folio:sorting'
/** Remember for this window that the agent is at work, in case that ends with a reload. */
function remember(on: boolean) {
  try {
    if (on) sessionStorage.setItem(running, 'on')
    else sessionStorage.removeItem(running)
  } catch {
    // Nobody hears of it then, and the thoughts are in the stream all the same.
  }
}
function wasRunning() {
  try {
    return sessionStorage.getItem(running) === 'on'
  } catch {
    return false
  }
}
/** Hear when a sort begins or ends. */
function watch(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Go to the page and write, or go back to where you were and have it sorted. */
function toggle(editor: PluginEditor) {
  if (editor.position().path === streamPath) return leave(editor)
  const writing = editor.position().mode === 'insert'
  before = !editor.canWrite() ? 'reading' : writing ? 'writing' : undefined
  if (before === 'reading') editor.run('reading')
  arrived = words(editor)
  editor.create(streamPath, '', { draft: true })
  editor.writeOn()
}
function leave(editor: PluginEditor) {
  const now = words(editor)
  // The agent is at work on this already, unless there is more of it.
  const known = new Set(arrived.split('\n'))
  const more = !sorting || now.split('\n').some((line) => !known.has(line))
  const here = () => editor.position().path === streamPath
  leaving = true
  // Someone may have jumped around on the page.
  while (here() && editor.canGoBack()) editor.run('back')
  if (here() && editor.notes().length > 1) editor.run('previous')
  leaving = false
  if (before === 'reading') editor.run('reading')
  if (before === 'writing' && !here()) editor.goOn()
  before = undefined
  if (now && more) void sort(editor)
}

/** Whoever opens a note for the first time after a sort sees what is new in there. */
function point(editor: PluginEditor) {
  editor.on('note.opened', async ({ path }) => {
    const news = unseen.get(path)
    if (!news) return
    unseen.delete(path)
    const { placesOf } = await import('./filed')
    if (editor.position().path === path) lightUp(placesOf(news, editor.text()))
  })
}
/** Tell people who leave the page in another way that their thoughts are still there. */
function remind(editor: PluginEditor) {
  let old: string | undefined
  editor.on('note.opened', ({ path }) => {
    if (path === streamPath) {
      old ??= words(editor)
      return
    }
    if (!leaving) before = undefined
    const now = words(editor)
    const changed = old !== undefined && now !== old
    old = undefined
    // After a sort, its own message says so.
    if (!now || !changed || leaving || sorting) return
    editor.notify('Your thoughts are waiting in the stream.', {
      label: 'Sort them',
      run: () => sort(editor),
    })
  })
}

/** A reload ends whatever the agent does. */
function goOn(editor: PluginEditor) {
  if (!wasRunning()) return
  remember(false)
  if (!words(editor)) return
  editor.notify('The editor closed before everything was sorted. What is left is still in the stream.', {
    label: 'Go on',
    run: () => sort(editor),
  })
}

/** Open the note that says how the agent sorts. */
async function edit(editor: PluginEditor) {
  const { sortingNote } = await import('../../agent/stream')
  const { path, text } = sortingNote(editor.notes())
  const isNew = !editor.notes().some((note) => note.path === path)
  editor.create(path, text)
  if (isNew)
    editor.notify('The agent goes by this note from now on. Delete it to go back to the original.')
}

export const stream: Plugin = {
  id: 'stream',
  label: 'Stream of thought',
  description:
    'A page for whatever comes to mind. The agent sorts it into your notes, and an archive keeps your own words.',
  commands: {
    stream: {
      label: 'Write down a stream of thought',
      leader: 'j',
      shortcut: 'Ctrl J',
      phrases:
        'stream of thought, stream of consciousness, brain dump, quick note, quick capture, capture a thought, inbox, scratchpad, jot down, dictate, free writing, organize my thoughts, sort into notes, write without thinking',
      menu: { label: 'Stream of thought', icon: 'Waves' },
      run(editor, what = '') {
        if (!what) return toggle(editor)
        if (what === 'sort') return sort(editor)
        if (what === 'archive') return archive(editor)
        if (what === 'edit') return edit(editor)
        editor.notify('Use :stream with sort, archive or edit.')
      },
    },
    'stream sort': {
      label: 'Sort the stream of thought into my notes',
      phrases:
        'organize my thoughts, file my thoughts, sort thoughts, process inbox, clean up inbox, put thoughts into notes, distribute notes',
      run: sort,
    },
    'stream archive': {
      label: 'Stream archive · everything I wrote, in my own words',
      leader: 'vj',
      phrases:
        'archive, look at everything I wrote into the stream, original notes, original thoughts, past thoughts, old thoughts, earlier thoughts, old ideas, unsorted thoughts, history of thoughts, all captures, raw notes, where did my thoughts go',
      run: (editor) => archive(editor),
    },
    'stream edit': {
      label: 'Change how the agent sorts my thoughts',
      phrases:
        'edit sorting prompt, customize sorting, stream prompt, stream instructions, filing rules',
      run: edit,
    },
  },
  extensions: (editor) => [
    streamPage(editor, {
      sort: () => void sort(editor),
      archive: () => void archive(editor),
      busy: () => sorting > 0,
      stop: () => stop,
      watch,
    }),
    glow(() => sorting > 0),
  ],
  start(editor) {
    editor.invite(streamPath, invitation())
    remind(editor)
    point(editor)
    setTimeout(() => goOn(editor))
    // The icon of an installed editor can open this page right away.
    const url = new URL(location.href)
    if (!url.searchParams.has('stream')) return
    url.searchParams.delete('stream')
    history.replaceState(history.state, '', url)
    setTimeout(() => (editor.position().path === streamPath ? editor.writeOn() : toggle(editor)))
  },
}
