import { ViewPlugin } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import { commentCards, undoAccept } from './cards'
import './style.css'

let cards: ReturnType<typeof commentCards> | undefined

// What follows `:comment`.
const actions: Record<string, () => void> = {
  '': () => cards?.show(),
  next: () => cards?.step(1),
  previous: () => cards?.step(-1),
  accept: () => cards?.accept(),
  dismiss: () => cards?.dismiss(),
  clear: () => cards?.clear(),
}

export const comments: Plugin = {
  id: 'comments',
  label: 'Comments',
  description:
    'Shows what the agent has to say about a passage next to it. Comments never change the note.',
  commands: {
    comment: {
      label: 'Open the comment at the cursor',
      leader: 'vc',
      shortcut: 'Ctrl .',
      phrases: 'comments, show comment, view comments, read comment, annotations, remarks, review notes',
      run(editor, what = '') {
        if (actions[what]) actions[what]()
        else editor.notify('Use :comment with next, previous, accept, dismiss or clear.')
      },
    },
    'comment next': {
      label: 'Go to the next comment',
      vim: ']c',
      phrases: 'next comment, jump to next remark, comment below',
      run: actions.next,
    },
    'comment previous': {
      label: 'Go to the previous comment',
      vim: '[c',
      phrases: 'previous comment, jump to last remark, comment above',
      run: actions.previous,
    },
    'comment accept': {
      label: 'Accept what a comment suggests',
      leader: 'vy',
      phrases: 'accept suggestion, apply suggestion, accept replacement, use suggested text',
      run: actions.accept,
    },
    'comment dismiss': {
      label: 'Dismiss the comment at the cursor',
      leader: 'vx',
      phrases: 'delete comment, remove comment, resolve comment, close comment, reject suggestion',
      run: actions.dismiss,
    },
    'comment clear': {
      label: 'Dismiss all comments in this note',
      phrases: 'delete all comments, remove all comments, clear comments, resolve all',
      run: actions.clear,
    },
  },
  extensions: (editor) => [
    ViewPlugin.define((view) => (cards = commentCards(view, editor))),
    undoAccept,
  ],
  start(editor) {
    editor.comments.watch((path, open) => cards?.draw(path, open))
    editor.on('note.opened', () => cards?.opened())
    editor.onEscape(() => !!cards?.covers() && cards.close())
    return () => {
      cards = undefined
    }
  },
}
