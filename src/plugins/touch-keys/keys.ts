import { currentCompletions } from '@codemirror/autocomplete'
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { formulaAt, inCode } from '../../editor/math'

/** Offer a character to the plugins that watch what someone types. */
function offered(view: EditorView, text: string) {
  const { from, to } = view.state.selection.main
  const insert = () => typing(view.state, view.state.replaceSelection(text))
  return view.state.facet(EditorView.inputHandler).some((handle) => handle(view, from, to, text, insert))
}
const typing = (state: EditorState, edit: TransactionSpec) =>
  state.update(edit, { userEvent: 'input.type', scrollIntoView: true })

/** Insert text as the keys of a keyboard do. */
export const type = (text: string) => (view: EditorView) => {
  if (!offered(view, text)) view.dispatch(typing(view.state, view.state.replaceSelection(text)))
}

const move = (view: EditorView, anchor: number) =>
  view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: 'select' })

/** Put marks around the cursor or the selected text. Plugins may know better how. */
export const pair = (open: string, close: string) => (view: EditorView) => {
  if (offered(view, open)) return
  const { state } = view
  const { empty, head } = state.selection.main
  if (empty && open === close && state.sliceDoc(head, head + close.length) === close)
    return move(view, head + close.length)
  const edit = state.changeByRange(({ from, to, anchor, head }) => ({
    changes: [
      { from, insert: open },
      { from: to, insert: close },
    ],
    range: EditorSelection.range(anchor + open.length, head + open.length),
  }))
  view.dispatch(typing(state, edit))
}

const dollars = pair('$', '$')

/** Start a formula in a sentence, or leave the one around the cursor. */
export function inlineMath(view: EditorView) {
  const { empty, head } = view.state.selection.main
  const formula = empty && formulaAt(view.state, head)
  if (formula && formula.closed && !formula.display) move(view, formula.to)
  else dollars(view)
}

/** What Tab does, which also accepts a suggestion. Outside of math it leaves brackets, too. */
export function next(view: EditorView) {
  const { state } = view
  const { empty, head } = state.selection.main
  // From the text of a link this goes on to its address.
  const [closing] = /^(?:\]\(|[)\]}$*_`])/.exec(state.sliceDoc(head, head + 2)) ?? []
  if (closing && empty && !currentCompletions(state).length && !formulaAt(state, head))
    move(view, head + closing.length)
  else runScopeHandlers(view, new KeyboardEvent('keydown', { key: 'Tab' }), 'editor')
}

function selectedLines({ doc, selection }: EditorState) {
  const { from, to } = selection.main
  const first = doc.lineAt(from).number
  return Array.from({ length: doc.lineAt(to).number - first + 1 }, (_, i) => doc.line(first + i))
}

// The cursor stays behind a mark that is added in front of it.
function change(state: EditorState, spec: ChangeSpec) {
  const changes = state.changes(spec)
  const selection = state.selection.map(changes, 1)
  return state.update({ changes, selection, userEvent: 'input', scrollIntoView: true })
}

/** Turn a line into a heading, then into smaller ones and back into text. */
export function nextHeading(state: EditorState) {
  const { from, text } = state.doc.lineAt(state.selection.main.head)
  const [marks] = /^(?:#{1,6}(?: +|$))?/.exec(text)!
  const level = marks.trim().length
  const insert = level < 3 ? '#'.repeat(level + 1) + ' ' : ''
  return change(state, { from, to: from + marks.length, insert })
}

/** Turn the selected lines into a list, or a list back into text. */
export function toggleList(state: EditorState) {
  const lines = selectedLines(state).filter(({ text }, _, { length }) => length === 1 || text.trim())
  const items = lines.map((line) => ({
    line,
    match: /^(\s*)((?:[-*+]|\d+[.)])(?:\s+|$))?/.exec(line.text)!,
  }))
  const listed = items.every(({ match }) => match[2])
  return change(
    state,
    items.map(({ line, match: [, indent, mark = ''] }) => {
      const from = line.from + indent.length
      return { from, to: from + (listed ? mark.length : 0), insert: listed || mark ? '' : '- ' }
    }),
  )
}

export function heading(view: EditorView) {
  const { state } = view
  if (inCode(state, state.selection.main.head)) type('#')(view)
  else view.dispatch(nextHeading(state))
}
export const list = (view: EditorView) => view.dispatch(toggleList(view.state))

/** Ask for the text of a link, or for the address if the text is there already. */
export function link(view: EditorView) {
  const { state } = view
  const { from, to } = state.selection.main
  const insert = `[${state.sliceDoc(from, to)}]()`
  const anchor = from + (from === to ? 1 : insert.length - 1)
  view.dispatch(typing(state, { changes: { from, to, insert }, selection: { anchor } }))
}
