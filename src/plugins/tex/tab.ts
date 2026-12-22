import type { EditorView } from '@codemirror/view'
import { formulaAt } from '../../editor/math'
import { edit, inserting } from '../../editor/vim'
import { aroundCursor, closers } from './pairs'

const token =
  /\\(begin|end)\s*\{[^{}]*\}|\\(left|right)(?![a-zA-Z])\s*(?:\\?[^\s\w])?|\\\\|\\[^]|[{}()[\]&]/g

/**
 * Where Tab goes from an offset in some TeX: past the group around it and into
 * the next argument, to the next cell or row, or nowhere at the end.
 */
export function nextStop(text: string, at: number) {
  let depth = 0
  for (const { 0: mark, 1: environment, 2: side, index } of text.slice(at).matchAll(token)) {
    const stop = at + index + mark.length
    if (environment === 'begin' || side === 'left' || /^[([{]$/.test(mark)) {
      if (mark === '{' && !depth && text[stop] === '}') return stop
      depth++
    } else if (environment || side || /^[)\]}]$/.test(mark)) {
      if (depth) depth--
      else
        return mark === '}'
          ? stop + (/^[_^]?\{/.exec(text.slice(stop, stop + 2))?.[0].length ?? 0)
          : stop
    } else if (depth) continue
    else if (mark === '&') return stop + /^(?: ?=)? ?/.exec(text.slice(stop, stop + 3))![0].length
    else if (mark === '\\\\') {
      const row = stop + /^\s*/.exec(text.slice(stop))![0].length
      // Leave a space in front of the next cell.
      return row > stop && text[row] === '&' && text[row - 1] === ' ' ? row - 1 : row
    }
  }
  return undefined
}

/** Tab leaves brackets and formulas. At the start of a line it still indents. */
export function tab(view: EditorView) {
  const { state } = view
  const { main, ranges } = state.selection
  if (!inserting(view) || !main.empty || ranges.length > 1) return false
  const { head, line, before } = aroundCursor(state)
  const formula = formulaAt(state, head)
  let to: number | undefined
  if (formula) {
    const stop = nextStop(state.sliceDoc(formula.start, formula.end), head - formula.start)
    to = stop === undefined ? (formula.closed ? formula.to : undefined) : formula.start + stop
    if (!before.trim() && (to === undefined || to > line.to)) return false
  } else to = state.field(closers).find(({ from }) => from === head)?.to
  if (to === undefined) return false
  edit(view, { selection: { anchor: to }, scrollIntoView: true, userEvent: 'select' })
  return true
}
