import { insertNewlineAndIndent } from '@codemirror/commands'
import { getIndentUnit } from '@codemirror/language'
import type { StateCommand, Transaction, TransactionSpec } from '@codemirror/state'
import { runScopeHandlers, type Command, type EditorView } from '@codemirror/view'
import {
  CodeMirror,
  getCM,
  Vim,
  type InsertModeChanges,
  type InsertModeKey,
} from '@replit/codemirror-vim'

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
    Object.assign([behind, behind.length], { toString: () => '' }),
  ].filter((step) => step !== '' && !(Array.isArray(step) && !behind)) as InsertModeChanges['changes']
}

const recorder = () => Vim.getVimGlobalState_().macroModeState
/** Whether Vim repeats keys. Then each of them does just what it says. */
export const repeating = () => recorder().isPlaying

/** Do something that Vim shall not record. */
function unrecorded<T>(run: () => T) {
  const macro = recorder()
  macro.isPlaying = true
  try {
    return run()
  } finally {
    macro.isPlaying = false
  }
}
/** Tell Vim what a dot repeats. */
function record(steps: InsertModeChanges['changes']) {
  const { lastInsertModeChanges: last } = recorder()
  // The cursor has moved since the last key, so a new edit starts here.
  if (last.maybeReset) last.changes = []
  last.maybeReset = false
  last.changes.push(...steps)
}
const learns = (view: EditorView) => getCM(view)?.state.vim?.insertMode && !repeating()

/**
 * Make an edit at the cursor that is more than typing, such as adding a
 * closing bracket. Vim only learns from plain typing what a dot repeats. It
 * already knows of a Backspace that was `pressed`.
 */
export function edit(view: EditorView, spec: TransactionSpec, pressed = false) {
  const tr = view.state.update(spec)
  if (!learns(view)) return view.dispatch(tr)
  unrecorded(() => view.dispatch(tr))
  record(steps(tr).slice(Number(pressed)))
}

/** A key that nobody has. A dot presses it to look at the text that is there by then. */
type Again = { key: string; edit(view: EditorView): TransactionSpec | undefined }

/** Define an edit that depends on the text in front of the cursor. */
export function editAgain(key: string, edit: Again['edit']): Again {
  CodeMirror.keys[key] = ({ cm6: view }: CodeMirror) => {
    const spec = edit(view)
    if (spec) change(getCM(view)!, view.state.update(spec))
  }
  return { key, edit }
}

/** Make such an edit for the first time. */
export function editFirst(view: EditorView, { key }: Again, spec: TransactionSpec) {
  if (!learns(view)) return view.dispatch(spec)
  unrecorded(() => view.dispatch(spec))
  record([new Vim.InsertModeKey(key, new KeyboardEvent('keydown'))])
}

/**
 * Take the last of these edits back and `type` some more. Vim forgets the edit.
 * It is about to add the Backspace that was `pressed`, which needs a character.
 */
export function takeBack(view: EditorView, { key }: Again, spec: TransactionSpec, typed: string) {
  if (!learns(view)) return view.dispatch(spec)
  const { changes } = recorder().lastInsertModeChanges
  const at = changes.findLastIndex((step) => step instanceof Vim.InsertModeKey && step.keyName === key)
  if (at < 0) return edit(view, spec, !typed)
  unrecorded(() => view.dispatch(spec))
  changes.splice(at, 1)
  record([typed || ' '])
}

// The register with what someone typed last joins the steps to a text.
Vim.InsertModeKey.prototype.toString = function (this: InsertModeKey) {
  return this.keyName === 'Enter' ? '\n' : ''
}

/** Make a change for Vim. One undo takes back everything that 3o or a dot has done. */
export function change(
  { cm6: view, curOp }: CodeMirror,
  { changes, selection, effects }: Pick<Transaction, 'changes' | 'selection'> & Partial<Transaction>,
) {
  // This is how Vim itself marks the first one.
  const start = curOp && !curOp.lastChange ? '.start' : ''
  view.dispatch({
    changes,
    selection,
    effects,
    scrollIntoView: true,
    userEvent: 'input.type.compose' + start,
  })
}

// Vim can only repeat the keys in this table.
CodeMirror.keys.Enter = ({ cm6 }: CodeMirror) =>
  runScopeHandlers(cm6, new KeyboardEvent('keydown', { key: 'Enter' }), 'editor')

/**
 * Enter and Backspace add and remove the marks of a list, and change the
 * numbers below. Vim would repeat all that as text, so let it press the key again.
 */
export const pressAgain =
  (key: 'Enter' | 'Backspace', command: StateCommand): Command =>
  (view) => {
    if (repeating()) {
      const target = { state: view.state, dispatch: (tr: Transaction) => change(getCM(view)!, tr) }
      return command(target) || (key === 'Enter' && insertNewlineAndIndent(target))
    }
    if (!learns(view)) return command(view)
    const done = unrecorded(() => command(view))
    // It records a Backspace itself.
    if (done && key === 'Enter') record([new Vim.InsertModeKey(key, new KeyboardEvent('keydown'))])
    return done
  }
