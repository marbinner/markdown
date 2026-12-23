import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { ChangeSet, type EditorSelection, type StateCommand, type Text } from '@codemirror/state'
import { CodeMirror, Vim } from '@replit/codemirror-vim'
import { container, formulaAt } from './math'

const marks = (line: string) => container.exec(line)![0]
/** What stands in front of the other lines of an item. */
const inside = (marks: string) => marks.replace(/[^>\s]/g, ' ')

/**
 * Go on with an equation. Its rows can start with a minus or a greater sign,
 * which Markdown takes for a list or a quote.
 */
const continueEquation: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly || state.selection.ranges.length > 1) return false
  const { head } = state.selection.main
  const equation = formulaAt(state, head)
  if (!equation?.display) return false
  const { from, text } = state.doc.lineAt(head)
  const row = marks(text)
  // An equation in a quote or a list item has these marks before each row.
  const start = inside(marks(state.doc.lineAt(equation.from).text))
  if (row === start || head < from + row.length) return false
  const indent = /^\s*/.exec(text.slice(start.length))![0]
  const line = state.replaceSelection('\n' + start + indent)
  dispatch(state.update(line, { scrollIntoView: true, userEvent: 'input' }))
  return true
}

/** Go on with a quote or a list. */
const continueMarkup: StateCommand = ({ state, dispatch }) =>
  insertNewlineContinueMarkup({
    state,
    dispatch(tr) {
      const changes: { from: number; to: number; insert: Text }[] = []
      tr.changes.iterChanges((from, to, _start, _end, insert) => changes.push({ from, to, insert }))
      const [here, ...numbers] = changes
      const { lines } = here.insert
      // CodeMirror also counts a line that only goes on with an item.
      const counts = lines === 1 || /\d[.)]\s*$/.test(here.insert.line(lines).text)
      if (!numbers.length || counts || state.selection.ranges.length > 1) return dispatch(tr)
      const { selection, scrollIntoView } = tr
      dispatch(state.update({ changes: here, selection, scrollIntoView, userEvent: 'input' }))
    },
  })

export const enter: StateCommand = (target) => continueEquation(target) || continueMarkup(target)

/**
 * What `o` and `O` of Vim do, and `r` with Enter for a selection. They go on
 * with a quote, a list or an equation, as Enter does.
 */
export function openLine(cm: CodeMirror) {
  breakLine(cm)
  // Vim itself forgets this after `r`.
  if (cm.state.vim?.visualMode) Vim.exitVisualMode(cm as Parameters<typeof Vim.exitVisualMode>[0], false)
}

/**
 * How a line starts that stays with the text below it. Enter makes another item
 * between an item and the rest of it, which takes over that rest.
 */
function withBelow(cm: CodeMirror) {
  const { doc, selection } = cm.cm6.state
  const { text, number } = doc.lineAt(selection.main.head)
  if (number === doc.lines) return
  const above = cm.state.vim?.lastEditActionCommand?.actionArgs?.after === false
  const below = doc.line(number + 1).text
  const start = marks(below)
  if (above && !/[^>\s]/.test(text)) return start === inside(start) ? start : undefined
  const rest = inside(marks(text))
  if (rest === marks(text) || !below.startsWith(rest) || !/\S/.test(below.slice(rest.length))) return
  if (start === inside(start)) return start
  // The first item of a list in the item. `O` adds one like it.
  if (!above || !/[-*+]\s+$/.test(start)) return
  return start + (/^\[[ x]\]\s/i.test(below.slice(start.length)) ? '[ ] ' : '')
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
  const quoted = /^[\s>]*>\s*$/.test(text) ? text.trimEnd() + ' ' : undefined
  const begin = (from === to ? withBelow(cm) : undefined) ?? quoted
  if (begin !== undefined) {
    const { changes, selection } = state.replaceSelection('\n' + begin)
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
  const goesOn = continueMarkup({
    state: written.state,
    dispatch({ changes, selection }) {
      const all = written.changes.compose(changes)
      const remove = ChangeSet.of({ from, to: from + word.length }, all.newLength)
      add(all.compose(remove), selection?.map(remove))
    },
  })
  if (!goesOn) CodeMirror.commands.newlineAndIndent(cm)
}
