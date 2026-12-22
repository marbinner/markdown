import { cursorDocEnd, cursorDocStart, deleteLine, redo, undo } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'

type TextCommand = {
  label: string
  /** Handled by the editor itself. The palette only shows it. */
  key: string
  phrases: string
  run(view: EditorView): boolean
}

/** Editing commands the palette lists while Vim is off, in place of the Vim keys. */
export const textCommands: Record<string, TextCommand> = {
  undo: {
    label: 'Undo',
    key: 'Ctrl Z',
    phrases: 'undo last change, take back, revert edit, undo typing',
    run: undo,
  },
  redo: {
    label: 'Redo',
    key: 'Ctrl Shift Z',
    phrases: 'redo last change, repeat undone edit',
    run: redo,
  },
  deleteline: {
    label: 'Delete current line',
    key: 'Ctrl Shift K',
    phrases: 'remove line, delete paragraph, cut line',
    run: deleteLine,
  },
  start: {
    label: 'Go to start of note',
    key: 'Ctrl Home',
    phrases: 'first line, top of document, beginning of file, jump to start, scroll to top',
    run: cursorDocStart,
  },
  end: {
    label: 'Go to end of note',
    key: 'Ctrl End',
    phrases: 'last line, bottom of page, end of file, jump to end, scroll to bottom',
    run: cursorDocEnd,
  },
}
