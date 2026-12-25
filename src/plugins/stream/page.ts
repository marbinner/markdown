import { Prec, StateField, type Extension } from '@codemirror/state'
import { EditorView, showPanel, type Panel } from '@codemirror/view'
import { touch } from '../../core/config'
import type { PluginEditor } from '../../core/pluginEditor'
import { formulaAt, inCode } from '../../editor/math'
import { isArchive, streamPath } from '../../notebook/stream'
import { icon } from '../../ui/icons'

const key = () => 'folio:' + import.meta.env.BASE_URL + 'stream-written'
const starts = (text: string) => text.split('\n').flatMap((line) => line.trim().slice(0, 40) || [])
function readTimes(): Record<string, number> {
  try {
    const { time, lines, times } = JSON.parse(localStorage.getItem(key()) ?? '{}')
    // An older version had one time for all of them.
    return times ?? Object.fromEntries((lines ?? []).map((line: string) => [line, time]))
  } catch {
    return {}
  }
}
/**
 * When someone wrote a line on this device, which matters for words such as
 * “tomorrow”. Nobody knows it for what came from another device.
 */
export function timesWritten() {
  const times = readTimes()
  return (line: string) => {
    const time = times[starts(line)[0]]
    return time ? new Date(time) : undefined
  }
}
let noting: ReturnType<typeof setTimeout> | undefined
/** The lines from before, which keep their times. */
let earlier: Set<string> | undefined
/** Remember when someone wrote what is new in the stream. */
export function noteTime(before: () => string, text: () => string) {
  earlier ??= new Set(starts(before()))
  clearTimeout(noting)
  noting = setTimeout(() => {
    const [now, old] = [Date.now(), readTimes()]
    const lines = starts(text()).slice(-200)
    const times = lines.flatMap((line) => {
      if (!earlier!.has(line)) return [[line, now]]
      return old[line] ? [[line, old[line]]] : []
    })
    earlier = undefined
    try {
      localStorage.setItem(key(), JSON.stringify({ times: Object.fromEntries(times) }))
    } catch {
      // The agent then goes by today.
    }
  }, 300)
}
let typed = 0
/** For how long nobody has typed on this page. */
export const sinceTyped = () => Date.now() - typed

type Actions = {
  sort: () => void
  archive: () => void
  /** The agent is at work on what this page says, or about to be. */
  busy: () => boolean
  /** Ends that, as soon as it has begun. */
  stop: () => (() => void) | undefined
  /** Hears when that changes. */
  watch: (listener: () => void) => () => void
}

/** What someone can do with the stream, over the end of the page. */
function buttons(editor: PluginEditor, { sort, archive, busy, stop, watch }: Actions) {
  return (view: EditorView): Panel => {
    function button(className: string, run: () => void) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = className
      // The keyboard stays in the note.
      el.onmousedown = (event) => event.preventDefault()
      el.onclick = run
      return el
    }
    const main = button('accent', sort)
    main.append('Sort into my notes')
    main.title = touch() ? '' : 'Ctrl J does this, too, and takes you back to your note'
    // It is there all the time, so that screen readers say what it says.
    const work = document.createElement('span')
    work.className = 'stream-work'
    work.role = 'status'
    const end = button('stream-stop', () => stop()?.())
    end.append('Stop')
    const talk = button('small stream-voice', () => editor.run('voice'))
    talk.append(icon('Mic'))
    talk.title = 'Say it instead'
    talk.setAttribute('aria-label', 'Record a voice message')
    talk.hidden = !editor.settings.plugins.voice
    const other = button('stream-archive', archive)
    other.title = 'Everything you wrote into the stream, in your own words'
    other.setAttribute('aria-label', 'Archive')
    const row = document.createElement('div')
    row.append(main, work, end, talk, other)
    const dom = document.createElement('div')
    dom.className = 'stream-buttons over-text'
    dom.append(row)
    let state = ''
    function draw() {
      const { doc } = view.state
      const empty = doc.length < 200 && !doc.toString().trim()
      // Recordings that nobody has written down yet are in the archive, too.
      const heard = editor.recordings.list().length > 0
      const next = `${empty} ${busy()} ${!!stop()} ${heard}`
      // This runs for every key that someone types.
      if (next === state) return
      state = next
      const says = busy() ? 'Sorting…' : ''
      // Screen readers say it again each time that someone sets it.
      if (work.textContent !== says) work.textContent = says
      const focused = document.activeElement
      main.hidden = empty || busy()
      end.hidden = !busy()
      // It has its place from the start, so that nothing jumps.
      end.style.visibility = stop() ? '' : 'hidden'
      // The focus would go away with its button, and typed words would go nowhere.
      if (focused && focused !== other && row.contains(focused)) queueMicrotask(() => view.focus())
      // Next to another button, its name would take too much room.
      const small = !empty || busy()
      other.classList.toggle('small', small)
      other.replaceChildren(icon('Archive'), ...(small ? [] : ['Archive']))
      other.hidden = !heard && !editor.notes().some(({ path }) => isArchive(path))
    }
    const unwatch = watch(() => {
      draw()
      // The message at the end could hide the line that someone writes.
      const line = view.hasFocus && view.coordsAtPos(view.state.selection.main.head)
      const { top, bottom } = view.scrollDOM.getBoundingClientRect()
      if (line && !busy() && line.bottom > top && line.top < bottom)
        view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main) })
    })
    const unhear = editor.recordings.watch(draw)
    draw()
    // They are there a moment after the page has loaded.
    void editor.recordings.ready().then(draw, () => {})
    return {
      dom,
      update: draw,
      destroy() {
        unwatch()
        unhear()
      },
    }
  }
}

/** How much room the buttons and a message above them take from the text. */
function covered({ scrollDOM }: EditorView) {
  const { top = Infinity } = document.querySelector('#toast:not(:empty)')?.getBoundingClientRect() ?? {}
  return Math.max(64, scrollDOM.getBoundingClientRect().bottom - top + 8)
}

/** What is different about the page on which people write their stream of thought. */
export function streamPage(editor: PluginEditor, actions: Actions): Extension {
  const here = () => editor.position().path === streamPath
  const panel = buttons(editor, actions)
  const current = () => (here() ? panel : null)
  return [
    // Above the search field and Vim’s command line.
    Prec.highest(
      StateField.define({
        create: current,
        update: current,
        provide: (field) => showPanel.from(field),
      }),
    ),
    EditorView.updateListener.of(({ transactions, startState, state }) => {
      if (!here()) return
      if (!transactions.some((one) => one.docChanged && one.isUserEvent('input'))) return
      typed = Date.now()
      noteTime(
        () => startState.doc.toString(),
        () => state.doc.toString(),
      )
    }),
    // Nobody counts lines here, and all of it looks like a finished text.
    EditorView.editorAttributes.of(() => (here() ? { class: 'stream-page' } : null)),
    // The line that someone writes stays above them.
    EditorView.scrollMargins.of((view) => (here() ? { bottom: covered(view) } : null)),
    Prec.high(
      EditorView.contentAttributes.of(() => (here() ? { 'aria-label': 'Stream of thought' } : null)),
    ),
    // The keyboard of a phone helps with sentences, and leaves formulas alone.
    EditorView.contentAttributes.compute(['doc', 'selection'], (state): Record<string, string> => {
      const { head } = state.selection.main
      const prose = here() && !formulaAt(state, head) && !inCode(state, head)
      return prose ? { autocorrect: 'on', autocapitalize: 'sentences' } : {}
    }),
  ]
}
