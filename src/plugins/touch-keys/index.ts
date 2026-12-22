import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
import { ViewPlugin, type EditorView } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { formulaAt } from '../../editor/math'
import { icon, type Icon } from '../../ui/icons'
import { heading, inlineMath, link, list, next, pair, type } from './keys'
import './style.css'

type Key = {
  /** For screen readers. */
  name: string
  face: string | { icon: Icon }
  press(view: EditorView, editor: PluginEditor): unknown
  /** Whether it can do something now. */
  ready?(view: EditorView): boolean
}

/** Set a formula on lines of its own, below the one that is being written. */
function displayMath(view: EditorView, editor: PluginEditor) {
  const { from, to, head } = view.state.selection.main
  const formula = formulaAt(view.state, head)
  if (from === to && formula) view.dispatch({ selection: { anchor: formula.to } })
  editor.insertBlock(`$$\n${view.state.sliceDoc(from, to)}\n$$`, 3 + to - from)
}

const keys: Key[] = [
  { name: 'Undo', face: { icon: 'Undo2' }, press: undo, ready: ({ state }) => undoDepth(state) > 0 },
  { name: 'Redo', face: { icon: 'Redo2' }, press: redo, ready: ({ state }) => redoDepth(state) > 0 },
  { name: 'Math in a sentence', face: '$', press: inlineMath },
  { name: 'Backslash', face: '\\', press: type('\\') },
  { name: 'Superscript', face: '^', press: type('^') },
  { name: 'Subscript', face: '_', press: type('_') },
  { name: 'Braces', face: '{ }', press: pair('{', '}') },
  { name: 'Parentheses', face: '( )', press: pair('(', ')') },
  { name: 'Next field or indent', face: { icon: 'ArrowRightToLine' }, press: next },
  { name: 'Display equation', face: { icon: 'Sigma' }, press: displayMath },
  { name: 'Heading', face: '#', press: heading },
  { name: 'List', face: { icon: 'List' }, press: list },
  { name: 'Link', face: { icon: 'Link' }, press: link },
  { name: 'Photo', face: { icon: 'Camera' }, press: (_view, editor) => editor.run('image') },
  { name: 'Hide keyboard', face: { icon: 'KeyboardOff' }, press: (view) => view.contentDOM.blur() },
]

/** One row for all notes. It shows while someone writes. */
function keyRow(editor: PluginEditor) {
  const bar = editor.bar('touch-keys', 'Keys for writing')
  let view: EditorView | undefined
  // The keyboard stays open as long as the note keeps the focus.
  bar.onmousedown = (event) => event.preventDefault()
  const buttons = keys.map(({ name, face, press }) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-label', name)
    button.append(typeof face === 'string' ? face : icon(face.icon))
    button.onclick = () => view && press(view, editor)
    return button
  })
  bar.append(...buttons)
  function draw(view: EditorView) {
    bar.hidden = !view.hasFocus || view.state.readOnly
    if (bar.hidden) return
    keys.forEach(({ ready }, i) => {
      // A disabled button would let go of the focus.
      if (ready) buttons[i].setAttribute('aria-disabled', String(!ready(view)))
    })
  }
  return ViewPlugin.define((current) => {
    view = current
    return { update: () => draw(current) }
  })
}

export const touchKeys: Plugin = {
  id: 'touch-keys',
  label: 'Keys above the keyboard',
  description:
    'A row of keys for math, lists, links, photos and undo while you write. On from the start on phones and tablets.',
  enabled: 'touch',
  extensions: keyRow,
}
