import { Prec, StateField, type Extension } from '@codemirror/state'
import { EditorView, showPanel, type Panel } from '@codemirror/view'
import { touch } from '../../core/config'
import type { PluginEditor } from '../../core/pluginEditor'
import { formulaAt, inCode } from '../../editor/math'
import { isArchive, streamPath } from '../../notebook/stream'
import { icon } from '../../ui/icons'

const key = () => 'folio:' + import.meta.env.BASE_URL + 'stream-written'
/** When someone last wrote on this page on this device. It matters for words such as “tomorrow”. */
export function lastWritten() {
  try {
    const saved = Number(localStorage.getItem(key()))
    return saved ? new Date(saved) : undefined
  } catch {
    return undefined
  }
}
let noted = 0
function noteTime() {
  // Often enough to know the day.
  if (Date.now() - noted < 60000) return
  noted = Date.now()
  try {
    localStorage.setItem(key(), String(noted))
  } catch {
    // The agent then goes by today.
  }
}

type Actions = {
  sort: () => void
  archive: () => void
  /** The agent is at work on what this page says. */
  busy: () => boolean
  /** Hears when that changes. */
  watch: (listener: () => void) => () => void
}

function button(className: string, run: (event: MouseEvent) => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = className
  // The keyboard stays in the note.
  el.onmousedown = (event) => event.preventDefault()
  el.onclick = run
  return el
}

/** What someone can do with the stream, over the end of the page. */
function buttons(editor: PluginEditor, { sort, archive, busy, watch }: Actions) {
  return (view: EditorView): Panel => {
    const dom = document.createElement('div')
    dom.className = 'stream-buttons over-text'
    const main = button('accent', (event) => {
      sort()
      // The button is off for as long as the agent works, and would keep the focus from the note.
      if (!event.detail) view.focus()
    })
    const other = button('stream-archive', archive)
    other.title = 'Everything you wrote into the stream, in your own words'
    other.setAttribute('aria-label', 'Archive')
    const row = document.createElement('div')
    row.append(main, other)
    dom.append(row)
    let state = ''
    function draw() {
      const { doc } = view.state
      const empty = doc.length < 200 && !doc.toString().trim()
      const next = `${empty} ${busy()}`
      // This runs for every key that someone types.
      if (next === state) return
      state = next
      main.hidden = empty && !busy()
      main.disabled = busy()
      main.replaceChildren(busy() ? 'Sorting…' : 'Sort into my notes')
      main.title = touch() ? '' : 'Ctrl J does this, too, and takes you back to your note'
      // Next to the other button, its name would take too much room.
      other.replaceChildren(icon('Archive'), ...(main.hidden ? ['Archive'] : []))
      other.hidden = !editor.notes().some(({ path }) => isArchive(path))
    }
    const stop = watch(draw)
    draw()
    return { dom, update: draw, destroy: stop }
  }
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
    EditorView.updateListener.of(({ transactions }) => {
      if (here() && transactions.some((one) => one.docChanged && one.isUserEvent('input'))) noteTime()
    }),
    // The line that someone writes stays above the buttons.
    EditorView.scrollMargins.of(() => (here() ? { bottom: 64 } : null)),
    // The keyboard of a phone helps with sentences, and leaves formulas alone.
    EditorView.contentAttributes.compute(['doc', 'selection'], (state): Record<string, string> => {
      const { head } = state.selection.main
      const prose = here() && !formulaAt(state, head) && !inCode(state, head)
      return prose ? { autocorrect: 'on', autocapitalize: 'sentences' } : {}
    }),
  ]
}
