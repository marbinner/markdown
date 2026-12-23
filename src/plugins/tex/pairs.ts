import {
  EditorSelection,
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { container, displayFormulas, formulaAt, inCode } from '../../editor/math'
import { edit, inserting, repeating } from '../../editor/vim'
import { emptyCells, environments, unclosed } from './environments'

const brackets: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
const wrappers: Record<string, string> = { ...brackets, $: '$', '*': '*', _: '_', '`': '`' }

// Closing marks that nobody typed. Typing one moves over it, so people who
// type every mark by hand get exactly what they typed.
type Closer = { from: number; to: number }

/** Remember marks that were just added, from left to right. */
export const addClosers = StateEffect.define<Closer[]>()
export const closers = StateField.define<readonly Closer[]>({
  create: () => [],
  update(value, tr) {
    if (value.length && tr.docChanged)
      value = value.flatMap((closer) => {
        const from = tr.changes.mapPos(closer.from, 1)
        const to = tr.changes.mapPos(closer.to, -1)
        return to - from === closer.to - closer.from ? [{ from, to }] : []
      })
    for (const effect of tr.effects) if (effect.is(addClosers)) value = [...effect.value, ...value]
    if (!value.length || (!tr.docChanged && !tr.selection)) return value
    // They are part of the text once the cursor leaves them behind.
    const { head } = tr.newSelection.main
    const line = tr.newDoc.lineAt(head)
    return value.filter(
      ({ from }) => head <= from && (from <= line.to || !tr.newDoc.sliceString(head, from).trim()),
    )
  },
})
/** The line up to the cursor and from there on. Paragraphs can be long. */
export function aroundCursor({ doc, selection }: EditorState) {
  const { head } = selection.main
  const line = doc.lineAt(head)
  return {
    head,
    line,
    before: doc.sliceString(Math.max(line.from, head - 250), head),
    after: doc.sliceString(head, Math.min(line.to, head + 20)),
  }
}

// The added marks right after the cursor. The first may be on the next line.
function following(state: EditorState) {
  const run: Closer[] = []
  let at = state.selection.main.head
  for (const closer of state.field(closers)) {
    if (closer.from !== at && (run.length || state.sliceDoc(at, closer.from).trim())) break
    run.push(closer)
    at = closer.to
  }
  return run
}

// [0,1) and (0,1] are intervals, while "[see a) or b)]" has a loose bracket.
function interval(state: EditorState, before: string, mark: string, typed: string) {
  if (mark + typed !== '])' && mark + typed !== ')]') return false
  const inside = before.slice(before.lastIndexOf(mark === ']' ? '[' : '(') + 1)
  return !!formulaAt(state, state.selection.main.head) || /^\s*[^\s,;]+\s*[,;]\s*[^\s,;]+$/.test(inside)
}

// Opening an equation or an environment also adds what closes it. Whoever
// types that, too, moves on to the one that is there.
function closeOnce(state: EditorState, typed: string): TransactionSpec | undefined {
  if (!/[$\]}]/.test(typed)) return
  const { head, line, before } = aroundCursor(state)
  const text = before + typed
  const [mark, name] = /(?:\$\$|\\\]|\\end\{([^{}]+)\})$/.exec(text) ?? []
  if (!mark) return
  const rest = state.sliceDoc(head, head + 200)
  // The brace after \end has its closing one already.
  const start = Number(typed === '}' && rest[0] === '}')
  const at = rest.indexOf(mark, start)
  // Drop the cells of a new environment that are still empty.
  const nothing = name ? emptyCells : /^[\s>]*$/
  if (at < 0 || !nothing.test(rest.slice(start, at))) return
  const formula = formulaAt(state, head)
  if (!formula) return
  // Keep both if each of them closes something.
  if (name) {
    const { open } = environments(state.sliceDoc(formula.start, head + 1 - mark.length))
    const nested = open.at(-2)?.name === name
    if (nested && unclosed(state.sliceDoc(formula.start, formula.end)) >= 0) return
  } else if (formula.end !== head + at || displayFormulas(state, head).some(({ closed }) => !closed))
    return

  const end = head + at + mark.length
  const last = state.doc.lineAt(end)
  // One on a line of its own is indented as it should be.
  const alone = last.from > head && /^[\s>]*$/.test(text.slice(0, -mark.length))
  return alone
    ? { changes: { from: line.from, to: last.from }, selection: { anchor: line.from + end - last.from } }
    : { changes: { from: head, to: end, insert: typed }, selection: { anchor: head + 1 } }
}

// A new environment brings empty cells along. Whoever types the marks between
// them, too, uses the ones that are there.
function fillCells(state: EditorState, typed: string): TransactionSpec | undefined {
  if (!/[&\\]/.test(typed)) return
  const { head, before } = aroundCursor(state)
  // One backslash starts a command, and two end a row.
  if (escaped.test(before) !== (typed === '\\')) return
  const rest = state.sliceDoc(head, head + 200)
  const next = (typed === '&' ? /^[\s>]*&=?[ \t]*/ : /^[ \t&=]*\\\\/).exec(rest)
  const end = rest.indexOf('\\end{')
  if (!next || end < 0 || !emptyCells.test(rest.slice(0, end)) || !formulaAt(state, head)) return
  return {
    changes: { from: head, to: head + next[0].length, insert: typed },
    selection: { anchor: head + 1 },
  }
}

// Close what is open instead of adding a second closing mark.
function close(state: EditorState, typed: string): TransactionSpec | undefined {
  if (!/[)\]}$.|{]/.test(typed)) return
  const { head, line, before, after } = aroundCursor(state)
  const run = following(state)
  const last = ({ to }: Closer) => state.sliceDoc(to - 1, to)
  const hit = run.findIndex((closer) => last(closer) === typed)
  // Dollars inside \text{ } don't end the formula around it.
  const inner = typed === '$' && run.slice(0, hit).some((closer) => last(closer) === '}')
  if (hit >= 0 && !inner) {
    const alone = run[0].from > line.to && !line.text.trim()
    const from = alone ? line.from : head
    return { changes: { from, to: run[hit].to - 1 }, selection: { anchor: from + 1 } }
  }
  if (run[0]?.from === head) {
    const mark = state.sliceDoc(head, run[0].to)
    const right = /\\right\\?$/.test(before) && mark.startsWith('\\right') && typed !== '{'
    if (right || interval(state, before, mark, typed))
      return { changes: { from: head, to: run[0].to, insert: typed }, selection: { anchor: head + 1 } }
  }
  if (typed === '{')
    return after.startsWith('{}') && state.field(closers).some(({ from }) => from === head + 1)
      ? { selection: { anchor: head + 1 } }
      : undefined
  if (typed === '$' && after.startsWith('$')) {
    const formula = formulaAt(state, head)
    if (formula?.closed && !formula.display && formula.end === head)
      return { selection: { anchor: head + 1 } }
  }
  return undefined
}

/** Matches in front of a character that a backslash takes. */
export const escaped = /(?:^|[^\\])(?:\\\\)*\\$/
const roomToClose = /^(?:$|[\s)\]},.;:!?$&|'"*_]|\\(?:right|end|[\\)\]}]))/
// Prices also start with a dollar. Wait for something that is surely math.
const dollar = /(?:^|[^\w\\$])\$((?:\d[\d.,]*)?\\?|(?<!\[\$)\])$/
const surelyMath = /^(?:\][\w\\-]|\\[^\s$]|[^\s\d\\$.,;:!?'"’“”„)\]}{]|\d[\d.,]*(?:\\[a-z]|[\^_=<>+]))$/i

function mateOf(typed: string, before: string, math: boolean) {
  const mate = brackets[typed]
  if (!mate) return
  const backslash = escaped.test(before)
  if (!math) {
    if (typed === '(' && backslash) return '\\)'
    // Leave \[ and smileys alone. A brace outside math follows a command.
    if (typed === '{' ? !/\\[a-z]+$/i.test(before) : backslash || /[:;]-?$/.test(before)) return
  } else if (backslash && typed !== '{') return
  const left = math && /\\left\\?$/.test(before) ? '\\right' : ''
  return left + (backslash ? '\\' : '') + mate
}

function open(state: EditorState, typed: string): TransactionSpec | undefined {
  const { head, before, after } = aroundCursor(state)
  const start = dollar.exec(before)?.[1]
  if ((start === undefined && !brackets[typed]) || !roomToClose.test(after) || inCode(state, head))
    return
  const formula = formulaAt(state, head)
  const marks: string[] = []
  const mate = mateOf(typed, before, !!formula)
  if (mate) marks.push(mate)
  if (
    start !== undefined &&
    formula?.closed === false &&
    formula.start === head - start.length &&
    surelyMath.test(start + typed) &&
    // A backslash hides the closing dollar behind it for a moment.
    !after.startsWith('$') &&
    !following(state).some(({ to }) => state.sliceDoc(to - 1, to) === '$')
  )
    marks.push('$')
  if (!marks.length) return
  let at = head + 1
  return {
    changes: { from: head, insert: typed + marks.join('') },
    selection: { anchor: at },
    effects: addClosers.of(marks.map((mark) => ({ from: at, to: (at += mark.length) }))),
  }
}

function wrap(state: EditorState, typed: string): TransactionSpec | undefined {
  const mate = wrappers[typed]
  const { ranges } = state.selection
  if (!mate || ranges.some(({ from, to }) => inCode(state, from) || inCode(state, to))) return
  if (!brackets[typed] && ranges.some(({ from }) => formulaAt(state, from))) return
  return state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    // Markdown wants no space next to its marks.
    const trim = !brackets[typed] && !!text.trim()
    const from = range.from + (trim ? text.length - text.trimStart().length : 0)
    const to = range.to - (trim ? text.length - text.trimEnd().length : 0)
    const [anchor, head] = range.anchor <= range.head ? [from, to] : [to, from]
    return {
      changes: [
        { from, insert: typed },
        { from: to, insert: range.empty ? '' : mate },
      ],
      range: EditorSelection.range(anchor + 1, head + 1),
    }
  })
}

export const android = typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent)

/** Whether someone types a character at the cursor, so that an edit may go along with it. */
export function plainTyping(view: EditorView, from: number, to: number, typed: string) {
  const { main } = view.state.selection
  // Input methods own the text around the cursor until they are done.
  if (android ? view.composing : view.compositionStarted) return false
  const here = typed.length === 1 && from === main.from && to === main.to
  return here && !view.state.readOnly && inserting(view)
}

function type(view: EditorView, from: number, to: number, typed: string) {
  if (!plainTyping(view, from, to, typed)) return false
  const { state } = view
  const { main, ranges } = state.selection
  const spec = !main.empty
    ? wrap(state, typed)
    : ranges.length === 1
      ? (closeOnce(state, typed) ?? fillCells(state, typed) ?? close(state, typed) ?? open(state, typed))
      : undefined
  if (!spec) return false
  edit(view, { ...spec, scrollIntoView: true, userEvent: 'input.type' })
  return true
}

const caretOnly = (view: EditorView) =>
  inserting(view) && view.state.selection.ranges.length === 1 && view.state.selection.main.empty

// Backspace removes both marks if there is nothing between them.
function erase(view: EditorView) {
  if (!caretOnly(view) || repeating()) return false
  const { state } = view
  const { head, line, before, after } = aroundCursor(state)
  function remove(from: number, to: number) {
    edit(view, { changes: { from, to }, scrollIntoView: true, userEvent: 'delete.backward' }, true)
    return true
  }
  const mate = before && wrappers[before.at(-1)!]
  const [closer] = following(state)
  if (mate && closer?.from === head && state.sliceDoc(closer.to - 1, closer.to) === mate)
    return remove(head - 1, closer.to)
  if (mate && after.startsWith(mate) && !inCode(state, head)) {
    // Between two formulas the dollars don't belong together.
    const odd = before.split('$').length % 2 === 0
    if (brackets[before.at(-1)!] || (mate === '$' && odd)) return remove(head - 1, head + 1)
  }
  if (!/^[\s>]*$/.test(line.text)) return false
  const equation = displayFormulas(state, head).find(({ start, end }) => start < head && head <= end)
  if (!equation?.closed || !/^[\s>]*$/.test(state.sliceDoc(equation.start, equation.end))) return false
  // Spaces that someone typed go first.
  const indent = continued(state.doc.lineAt(equation.from).text).length
  return head === line.from + indent && remove(equation.start, equation.to)
}

/** Where a new line starts inside the same quote or list item. */
export const continued = (line: string) =>
  container.exec(line)![0].replace(/[-*+]|\d+[.)]/g, (mark) => ' '.repeat(mark.length))

// Enter after $$ on a line of its own opens an equation.
function openEquation(view: EditorView) {
  if (!caretOnly(view)) return false
  const { state } = view
  const { head, line } = aroundCursor(state)
  const indent = container.exec(line.text)![0].length
  const mark = line.text.slice(indent)
  if ((mark !== '$$' && mark !== '\\[') || head < line.to) return false
  const equations = displayFormulas(state, head)
  const opens = equations.some(({ from }) => from === line.from + indent)
  // With a closing mark below, it is complete.
  if (!opens || equations.every(({ closed }) => closed)) return false
  const next = '\n' + continued(line.text)
  edit(view, {
    changes: { from: head, insert: next + next + (mark === '$$' ? '$$' : '\\]') },
    selection: { anchor: head + next.length },
    scrollIntoView: true,
    userEvent: 'input',
  })
  return true
}

// A line break in ordinary text leaves brackets open. Marks that nobody typed
// would move down with the cursor and end up behind an equation or a list.
function leaveOpen(view: EditorView) {
  if (!caretOnly(view)) return false
  const { state } = view
  const { head } = state.selection.main
  const run = following(state)
  if (run[0]?.from === head && !formulaAt(state, head))
    edit(view, { changes: { from: head, to: run.at(-1)!.to }, userEvent: 'input' })
  return false
}

export const pairs = [
  closers,
  EditorView.inputHandler.of(type),
  Prec.highest(
    keymap.of([
      { key: 'Backspace', run: erase },
      { key: 'Enter', run: (view) => openEquation(view) || leaveOpen(view) },
    ]),
  ),
]
