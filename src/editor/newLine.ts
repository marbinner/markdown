import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import type { StateCommand, Transaction } from '@codemirror/state'
import { CodeMirror } from '@replit/codemirror-vim'
import { container, formulaAt } from './math'

type Target = Parameters<StateCommand>[0]

const marks = (line: string) => container.exec(line)![0]
/** What the next line of the same quote or list item starts with. */
const next = (line: string) => '\n' + marks(line).replace(/[^>]/g, ' ')

function insert({ state, dispatch }: Target, text: string) {
  dispatch(state.update(state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' }))
  return true
}

/**
 * Go on with an equation. Its rows can start with a minus or a greater sign,
 * which Markdown takes for a list or a quote.
 */
export function continueEquation(target: Target) {
  const { state } = target
  if (state.readOnly || state.selection.ranges.length > 1) return false
  const { head } = state.selection.main
  const equation = formulaAt(state, head)
  if (!equation?.display) return false
  const { from, text } = state.doc.lineAt(head)
  const row = '\n' + marks(text)
  const start = next(state.doc.lineAt(equation.from).text)
  if (row.trimEnd() === start.trimEnd() || head < from + marks(text).length) return false
  return insert(target, start)
}

function continueBlock(target: Target) {
  if (continueEquation(target)) return true
  const { doc, selection } = target.state
  const { text } = doc.lineAt(selection.main.head)
  // Enter ends a list at an empty item. Opening a line keeps what is there.
  if (marks(text) === text && /[^>\s]/.test(text)) return insert(target, next(text))
  return insertNewlineContinueMarkup(target)
}

/** What `o` and `O` of Vim do. They go on with a quote, a list or an equation, as Enter does. */
export function openLine(cm: CodeMirror) {
  const { cm6: view } = cm
  function dispatch({ changes, selection }: Transaction) {
    // This is how Vim says that one undo takes back everything that 3o has done.
    const userEvent = 'input.type.compose' + (cm.curOp?.lastChange ? '' : '.start')
    view.dispatch({ changes, selection, scrollIntoView: true, userEvent })
  }
  if (!continueBlock({ state: view.state, dispatch })) CodeMirror.commands.newlineAndIndent(cm)
}
