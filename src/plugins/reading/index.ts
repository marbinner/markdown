import { EditorState, Transaction, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { getCM, Vim } from '@replit/codemirror-vim'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { liveMode, renderAll } from '../../editor/live'
import { longPress } from '../../editor/pointer'
import { icon } from '../../ui/icons'
import { fingers } from '../../ui/viewport'
import { readingKeys } from './keys'
import './style.css'

// Reading belongs to the window. It is still on after a reload, which a phone
// does by itself when it needs memory.
const storage = 'folio:reading'
let reads: boolean | undefined

function isReading() {
  try {
    reads ??= sessionStorage.getItem(storage) === 'on'
  } catch {
    // Without storage, it only ends with the page.
  }
  return !!reads
}
function remember(on: boolean) {
  reads = on
  try {
    sessionStorage.setItem(storage, on ? 'on' : 'off')
  } catch {
    // The same here.
  }
}

function toggle(editor: PluginEditor, on = !isReading()) {
  if (on === isReading()) return
  remember(on)
  editor.refresh()
  // Browsers let go of a text that stops being editable. On a phone, the next
  // tap says where to write.
  if (on || !fingers()) editor.focus()
  else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/** Tells that you are reading, and takes you back to editing. */
function sign(editor: PluginEditor, edit: () => void) {
  const el = document.createElement('div')
  el.className = 'reading-sign'
  const back = document.createElement('button')
  back.type = 'button'
  back.title = 'Go back (Alt ←)'
  back.setAttribute('aria-label', 'Go back')
  back.append(icon('ArrowLeft'))
  back.onclick = () => editor.run('back')
  const label = document.createElement('span')
  label.append(icon('Glasses'), 'Reading')
  const button = document.createElement('button')
  button.type = 'button'
  button.title = 'Go back to editing (Ctrl Shift E)'
  button.append(icon('Pencil'), 'Edit')
  button.onclick = edit
  el.append(back, label, button)
  return {
    el,
    update: () => (back.hidden = !editor.canGoBack()),
  }
}

/**
 * The cursor does not show, but it is where the outline, the agent and the next
 * visit take the note to be. Let it follow the page.
 */
function follow(view: EditorView) {
  const { state, scrollDOM, contentDOM } = view
  const { empty, head } = state.selection.main
  const { top, bottom } = scrollDOM.getBoundingClientRect()
  if (!empty || bottom <= top) return
  const here = view.lineBlockAt(head)
  const start = view.documentTop
  if (start + here.bottom > top && start + here.top < bottom) return
  const x = contentDOM.getBoundingClientRect().left + 30
  const anchor = view.posAtCoords({ x, y: (top + bottom) / 2 }, false)
  view.dispatch({ selection: { anchor }, userEvent: 'select.follow' })
}

// The browser puts its own cursor beside a block that is drawn again, and
// CodeMirror takes that for a move. A command also brings its place into view.
const stay = EditorState.transactionFilter.of((tr) => {
  const moved = tr.annotation(Transaction.userEvent) === 'select' && tr.newSelection.main.empty
  return moved && !tr.scrollIntoView ? [] : tr
})

/** Vim shouldn't be in the middle of something when it gets the note back. */
function finishVim(view: EditorView) {
  const cm = getCM(view)
  const { insertMode, visualMode } = cm?.state.vim ?? {}
  if (cm && (insertMode || visualMode)) Vim.handleKey(cm, '<Esc>', 'user')
}

function reader(editor: PluginEditor) {
  return ViewPlugin.define((view) => {
    const edit = () => toggle(editor, false)
    const { el, update } = sign(editor, edit)
    const press = readingKeys(view, editor, edit)
    let timer = 0
    function scrolled() {
      clearTimeout(timer)
      timer = window.setTimeout(() => follow(view), 200)
    }
    queueMicrotask(() => finishVim(view))
    update()
    // Above the search panel, if that is open.
    view.scrollDOM.after(el)
    view.dom.addEventListener('keydown', press, true)
    view.scrollDOM.addEventListener('scroll', scrolled)
    return {
      update: ({ selectionSet }) => void (selectionSet && update()),
      destroy() {
        clearTimeout(timer)
        // The keyboard would write nowhere as long as something else is selected.
        longPress(view.state)?.removeAllRanges()
        el.remove()
        view.dom.removeEventListener('keydown', press, true)
        view.scrollDOM.removeEventListener('scroll', scrolled)
      },
    }
  })
}

const readOnly = (editor: PluginEditor): Extension => [
  renderAll.of(true),
  EditorState.readOnly.of(true),
  EditorView.editable.of(false),
  EditorView.contentAttributes.of({ role: 'document', tabindex: '0', 'aria-label': 'Note' }),
  EditorView.editorAttributes.of({ class: 'cm-reading' }),
  stay,
  reader(editor),
  // Someone chose another layout.
  EditorView.updateListener.of(({ transactions }) => {
    if (transactions.some(({ effects }) => effects.some((effect) => effect.is(liveMode))))
      queueMicrotask(() => toggle(editor, false))
  }),
]

export const reading: Plugin = {
  id: 'reading',
  label: 'Reading view',
  description:
    'Shows the whole note as finished text that cannot change by accident. Links open with a tap.',
  commands: {
    reading: {
      label: 'Read the note without editing',
      leader: 'vr',
      shortcut: 'Ctrl Shift E',
      phrases:
        'reading view, reading mode, read mode, read only, preview note, view note, focus on reading, stop reading, lock note, leave reading view',
      menu: { label: 'Reading view', icon: 'Glasses', pressed: isReading },
      run: (editor) => toggle(editor),
    },
  },
  extensions: (editor) => (isReading() ? readOnly(editor) : []),
  start(editor) {
    // There is nothing to read in a new note.
    editor.on('note.opened', () => {
      if (!editor.text()) toggle(editor, false)
    })
    return () => remember(false)
  },
}
