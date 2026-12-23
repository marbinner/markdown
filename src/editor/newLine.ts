import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { ChangeSet, type EditorSelection, type StateCommand } from '@codemirror/state'
import { CodeMirror, Vim } from '@replit/codemirror-vim'
import { container, formulaAt } from './math'

const marks = (line: string) => container.exec(line)![0]

/**
 * Go on with an equation. Its rows can start with a minus or a greater sign,
 * which Markdown takes for a list or a quote.
 */
export const continueEquation: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly || state.selection.ranges.length > 1) return false
  const { head } = state.selection.main
  const equation = formulaAt(state, head)
  if (!equation?.display) return false
  const { from, text } = state.doc.lineAt(head)
  const row = marks(text)
  // An equation in a quote or a list item has these marks before each row.
  const start = marks(state.doc.lineAt(equation.from).text).replace(/[^>\s]/g, ' ')
  if (row === start || head < from + row.length) return false
  const indent = /^\s*/.exec(text.slice(start.length))![0]
  const line = state.replaceSelection('\n' + start + indent)
  dispatch(state.update(line, { scrollIntoView: true, userEvent: 'input' }))
  return true
}

/**
 * What `o` and `O` of Vim do, and `r` with Enter for a selection. They go on
 * with a quote, a list or an equation, as Enter does.
 */
export function openLine(cm: CodeMirror) {
  breakLine(cm)
  // Vim itself forgets this after `r`.
  if (cm.state.vim?.visualMode) Vim.exitVisualMode(cm as Parameters<typeof Vim.exitVisualMode>[0], false)
}

function breakLine(cm: CodeMirror) {
  const { cm6: view } = cm
  function add(changes: ChangeSet, selection: EditorSelection | undefined) {
    // This is how Vim says that one undo takes back everything that 3o has done.
    const first = cm.curOp && !cm.curOp.lastChange
    const userEvent = 'input.type.compose' + (first ? '.start' : '')
    view.dispatch({ changes, selection, scrollIntoView: true, userEvent })
  }
  const { state } = view
  if (state.readOnly) return
  if (continueEquation({ state, dispatch: ({ changes, selection }) => add(changes, selection) })) return
  const { from, to } = state.selection.main
  const { from: start, text } = state.doc.lineAt(from)
  // A blank line of a quote goes on with its marks, also below a list.
  if (/^[\s>]*>\s*$/.test(text)) {
    const { changes, selection } = state.replaceSelection('\n' + text.trimEnd() + ' ')
    return add(state.changes(changes), selection as EditorSelection)
  }
  // Enter takes away an empty item and the spaces of a line break. Behind a
  // word it only adds, so put one there until the new line is made.
  const word = /(?:>|\S\s+)$/.test(state.sliceDoc(start, from)) ? 'word' : ''
  const written = state.update({
    changes: { from, to, insert: word },
    selection: { anchor: from + word.length },
    filter: false,
  })
  const goesOn = insertNewlineContinueMarkup({
    state: written.state,
    dispatch({ changes, selection }) {
      const all = written.changes.compose(changes)
      const remove = ChangeSet.of({ from, to: from + word.length }, all.newLength)
      add(all.compose(remove), selection?.map(remove))
    },
  })
  if (!goesOn) CodeMirror.commands.newlineAndIndent(cm)
}
