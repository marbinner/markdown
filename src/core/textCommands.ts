import { cursorDocEnd, cursorDocStart, deleteLine, redo, undo } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'

type TextCommand = {
  label: string
  /** Handled by the editor itself. The palette only shows it. */
  key: string
  /** The same for Vim. */
  vim: string
  phrases: string
  run(view: EditorView): boolean
}

/** Editing commands that the palette also runs, for screens without a keyboard. */
export const textCommands: Record<string, TextCommand> = {
  undo: {
    label: 'Undo',
    key: 'Ctrl Z',
    vim: 'u',
    phrases: 'undo last change, take back, revert edit, undo typing',
    run: undo,
  },
  redo: {
    label: 'Redo',
    key: 'Ctrl Shift Z',
    vim: 'Ctrl R',
    phrases: 'redo last change, repeat undone edit',
    run: redo,
  },
  deleteline: {
    label: 'Delete current line',
    key: 'Ctrl Shift K',
    vim: 'dd',
    phrases: 'remove line, delete paragraph, cut line',
    run: deleteLine,
  },
  start: {
    label: 'Go to start of note',
    key: 'Ctrl Home',
    vim: 'gg',
    phrases: 'first line, top of document, beginning of file, jump to start, scroll to top',
    run: cursorDocStart,
  },
  end: {
    label: 'Go to end of note',
    key: 'Ctrl End',
    vim: 'G',
    phrases: 'last line, bottom of page, end of file, jump to end, scroll to bottom',
    run: cursorDocEnd,
  },
}
