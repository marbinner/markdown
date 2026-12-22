import type { EditorView } from '@codemirror/view'

/**
 * The keyboard of an Android phone holds on to the word that is being written.
 * It would put the next letters in the place of that word, wherever an edit has
 * moved the cursor by then. Losing the focus for a moment makes it let go.
 */
export function finishWord(view: EditorView) {
  if (!view.composing) return
  // The list of suggestions would close.
  const quiet = (event: Event) => event.stopPropagation()
  view.dom.addEventListener('blur', quiet, { capture: true, once: true })
  view.contentDOM.blur()
  view.focus()
}
