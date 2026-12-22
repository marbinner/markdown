import { closeSearchPanel, findNext, findPrevious } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import { getCM } from '@replit/codemirror-vim'
import type { PluginEditor } from '../../core/pluginEditor'

type Move = (view: EditorView, editor: PluginEditor) => unknown

const scroll =
  (amount: (screen: number, line: number) => number): Move =>
  ({ scrollDOM, defaultLineHeight: line }) =>
    scrollDOM.scrollBy({ top: amount(scrollDOM.clientHeight, line) })
// Repeat a little, so that the eye finds its line again.
const down = scroll((screen, line) => screen - 2 * line)
const up = scroll((screen, line) => 2 * line - screen)
const halfDown = scroll((screen) => screen / 2)
const halfUp = scroll((screen) => -screen / 2)
const lineDown = scroll((_, line) => 2 * line)
const lineUp = scroll((_, line) => -2 * line)
const top: Move = ({ scrollDOM }) => scrollDOM.scrollTo({ top: 0 })
// The height of what is far away is only a guess, so ask for the last line.
const bottom: Move = (view) =>
  view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.length) })

const keys: Record<string, Move> = {
  ' ': down,
  'Shift+ ': up,
  PageDown: down,
  PageUp: up,
  'Ctrl+d': halfDown,
  'Ctrl+u': halfUp,
  ArrowDown: lineDown,
  ArrowUp: lineUp,
  j: lineDown,
  k: lineUp,
  Home: top,
  End: bottom,
  g: top,
  G: bottom,
  '/': (_view, editor) => editor.run('findtext'),
  n: findNext,
  N: findPrevious,
  Escape: closeSearchPanel,
}

/** Keys move the page, and none of them reaches the text or Vim. */
export const readingKeys = (view: EditorView, editor: PluginEditor, edit: () => void) =>
  function press(event: KeyboardEvent) {
    const { key, target, shiftKey, ctrlKey, metaKey, altKey } = event
    // The search panel has keys of its own. Plugins use Alt, such as for the next heading.
    if (event.isComposing || altKey || !view.contentDOM.contains(target as Node)) return
    // Vim's command line works here, too.
    if (key === ':') return
    const name = (ctrlKey ? 'Ctrl+' : '') + (shiftKey && key === ' ' ? 'Shift+' : '') + key
    const run = metaKey ? undefined : name === 'i' && getCM(view) ? edit : keys[name]
    event.stopPropagation()
    if (!run) return
    event.preventDefault()
    run(view, editor)
  }
