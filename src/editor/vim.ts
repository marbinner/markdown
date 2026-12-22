import { getIndentUnit } from '@codemirror/language'
import type { Transaction, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { getCM, Vim, type InsertModeChanges } from '@replit/codemirror-vim'

/** Whether keys put text into the note: in insert mode, or with Vim off. */
export function inserting(view: EditorView) {
  const { vim, overwrite } = getCM(view)?.state ?? {}
  return !vim || (!!vim.insertMode && !overwrite)
}

// What to press and type around the cursor to repeat an edit. Text behind the
// cursor comes with its length, which tells Vim to stay in front of it.
function steps({ changes, startState, newDoc, newSelection }: Transaction) {
  const { doc, selection } = startState
  const cursor = selection.main.head
  const { head } = newSelection.main
  let from = cursor
  let to = cursor
  changes.iterChangedRanges((start, end) => {
    from = Math.min(from, start)
    to = Math.max(to, end)
  })
  let start = changes.mapPos(from, -1)
  let end = changes.mapPos(to, 1)
  // The cursor may also move over text that stays the same.
  if (head > end) [to, end] = [to + head - end, head]
  while (
    from < cursor &&
    start < head &&
    doc.sliceString(from, from + 1) === newDoc.sliceString(start, start + 1)
  ) {
    from++
    start++
  }
  // Backspace takes a whole step of indentation at once.
  const unit = getIndentUnit(startState)
  let backspaces = 0
  for (let at = cursor; at > from; backspaces++) {
    const before = doc.sliceString(doc.lineAt(at).from, at)
    at -= /^ +$/.test(before) ? before.length % unit || unit : 1
    // Put back what goes too far.
    if (at < from) [from, start] = [at, start - from + at]
  }
  const press = (key: string, times: number) =>
    Array.from(
      { length: Math.max(0, times) },
      () => new Vim.InsertModeKey(key, new KeyboardEvent('keydown')),
    )
  const behind = newDoc.sliceString(head, end)
  return [
    ...press('Backspace', backspaces),
    ...press('Delete', to - cursor),
    newDoc.sliceString(start, head),
    [behind, behind.length],
  ].filter((step) => step !== '' && !(Array.isArray(step) && !behind)) as InsertModeChanges['changes']
}

const recorder = () => Vim.getVimGlobalState_().macroModeState
/** Whether Vim repeats keys. Then each of them does just what it says. */
export const repeating = () => recorder().isPlaying

/**
 * Make an edit at the cursor that is more than typing, such as adding a
 * closing bracket. Vim only learns from plain typing what a dot repeats. It
 * already knows of a Backspace that was `pressed`.
 */
export function edit(view: EditorView, spec: TransactionSpec, pressed = false) {
  const tr = view.state.update(spec)
  if (!getCM(view)?.state.vim?.insertMode || repeating()) return view.dispatch(tr)
  const macro = recorder()
  macro.isPlaying = true
  try {
    view.dispatch(tr)
  } finally {
    macro.isPlaying = false
  }
  const { lastInsertModeChanges: last } = macro
  // The cursor has moved since the last key, so a new edit starts here.
  if (last.maybeReset) last.changes = []
  last.maybeReset = false
  last.changes.push(...steps(tr).slice(Number(pressed)))
}
