import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import {
  ChangeSet,
  countColumn,
  type EditorState,
  type StateCommand,
  type Text,
} from '@codemirror/state'
import { CodeMirror, Vim } from '@replit/codemirror-vim'
import { container, formulaAt, inCode } from './math'
import { change } from './vim'

const marks = (line: string) => container.exec(line)![0]
/** What stands in front of the other lines of an item. */
const inside = (marks: string) => marks.replace(/[^>\s]/g, ' ')
const blank = (line: string) => !/[^>\s]/.test(line)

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
  if (!(row || start) || head < from + row.length) return false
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
      const [{ from, to, insert }, ...numbers] = changes
      // CodeMirror also counts a line that only goes on with an item, and one
      // that loses its indentation.
      const number = /\d[.)]\s*$/
      const counts = number.test(insert.line(insert.lines).text) || number.test(state.sliceDoc(from, to))
      if (!numbers.length || counts || state.selection.ranges.length > 1) return dispatch(tr)
      const { selection, scrollIntoView } = tr
      dispatch(
        state.update({ changes: { from, to, insert }, selection, scrollIntoView, userEvent: 'input' }),
      )
    },
  })

export const enter: StateCommand = (target) => continueEquation(target) || continueMarkup(target)

type Action = (
  cm: CodeMirror,
  args: { after?: boolean; repeat?: number },
  vim: { insertMode: boolean },
) => void
/** What `o` and `O` of Vim do. Vim itself does not tell `openLine` which one it is. */
export const newLineAction: Action = function (this: { enterInsertMode: Action }, cm, args, vim) {
  vim.insertMode = true
  const { line } = cm.getCursor()
  if (!args.after && line === cm.firstLine()) {
    cm.replaceRange('\n', new CodeMirror.Pos(line, 0))
    cm.setCursor(line, 0)
  } else {
    const above = args.after ? line : line - 1
    cm.setCursor(above, cm.getLine(above).length)
    breakLine(cm, !args.after)
  }
  this.enterInsertMode(cm, { repeat: args.repeat }, vim)
}

/** What `r` with Enter does. */
export function openLine(cm: CodeMirror) {
  breakLine(cm)
  // Vim itself forgets this for a selection.
  if (cm.state.vim?.visualMode) Vim.exitVisualMode(cm as Parameters<typeof Vim.exitVisualMode>[0], false)
}

/**
 * How a line starts that stays with the text below it. Enter makes another item
 * between an item and the rest of it, which takes over that rest.
 */
function withBelow({ doc, selection }: EditorState, forBelow: boolean) {
  const { text, number } = doc.lineAt(selection.main.head)
  let next = number + 1
  const joins = forBelow && blank(text)
  // The rest of an item can also follow after a blank line.
  while (!joins && next < doc.lines && blank(doc.line(next).text)) next++
  if (next > doc.lines) return
  const below = doc.line(next).text
  const start = marks(below)
  const plain = start === inside(start)
  if (joins) {
    if (!plain) return
    // The first line of a theorem has to stay the first.
    return below.startsWith('[!', start.length) ? start.replace(/>\s*$/, '') : start
  }
  const item = marks(text)
  if (item === inside(item) || blank(below)) return
  // Stay out of a quote or a theorem that only starts in the item.
  const quotes = item.split('>').length - 1
  const [rest] = new RegExp(`^(?:\\s*>){${quotes}}\\s*`).exec(below) ?? []
  if (rest === undefined || countColumn(rest, 4) < countColumn(item, 4)) return
  if (plain) return rest
  if (!forBelow) return
  // The first item of a list in the item. `O` adds one like it, but a list with
  // numbers has only one first item.
  if (!/[-*+]\s+$/.test(start)) return rest
  return start + (/^\[[ x]\]\s/i.test(below.slice(start.length)) ? '[ ] ' : '')
}

/** Go on with a quote, a list or an equation, as Enter does. `O` does it `forBelow`. */
function breakLine(cm: CodeMirror, forBelow = false) {
  const { state } = cm.cm6
  if (state.readOnly) return
  if (state.selection.ranges.length > 1) return CodeMirror.commands.newlineAndIndent(cm)
  if (continueEquation({ state, dispatch: (tr) => change(cm, tr) })) return
  const { from, to } = state.selection.main
  const { from: start, text } = state.doc.lineAt(from)
  // A blank line of a quote goes on with its marks, also below a list.
  const quoted = /^[\s>]*>\s*$/.test(text) ? text.trimEnd() + ' ' : undefined
  // So does a line that only goes on with an item or a quote.
  const own = marks(text)
  const goes = own === inside(own) && (own.includes('>') || !inCode(state, from)) ? own : undefined
  const begin = (from === to ? withBelow(state, forBelow) : undefined) ?? quoted ?? goes
  if (begin !== undefined) return change(cm, state.update(state.replaceSelection('\n' + begin)))
  // Enter takes away an empty item and the spaces of a line break. Behind a
  // word it only adds, so put one there until the new line is made.
  const word = /(?:>|\S\s+|\d[.)])$/.test(state.sliceDoc(start, from)) ? 'word' : ''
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
      change(cm, { changes: all.compose(remove), selection: selection?.map(remove) })
    },
  })
  if (!goesOn) CodeMirror.commands.newlineAndIndent(cm)
}
