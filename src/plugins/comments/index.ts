import { ViewPlugin } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { icon } from '../../ui/icons'
import { commentCards, undoAccept } from './cards'
import './style.css'

let cards: ReturnType<typeof commentCards> | undefined
/** Keeps the button in the bar at the bottom up to date. */
let count = () => {}
let shown = () => true

/** Hide the comments, or show them again. They stay where they are. */
function toggle(editor: PluginEditor) {
  const comments = !editor.settings.comments
  editor.saveSettings({ comments })
  if (!editor.comments.of(editor.position().path).length)
    editor.notify(comments ? 'Comments show again' : 'Comments are hidden')
}
/** A button with the number of comments on this note, which hides and shows them. */
function counter(editor: PluginEditor) {
  const button = editor.button('comment-count', () => toggle(editor))
  return () => {
    const { length } = editor.comments.of(editor.position().path)
    const { comments: on } = editor.settings
    const state = `${length} ${on}`
    // This runs for every key that someone types.
    if (button.dataset.state === state) return
    button.dataset.state = state
    button.hidden = !length
    button.replaceChildren(icon(on ? 'MessageSquareText' : 'MessageSquareOff'), String(length))
    button.classList.toggle('off', !on)
    const label = `${on ? 'Hide' : 'Show'} ${length === 1 ? 'the comment' : length + ' comments'}`
    button.title = label
    button.setAttribute('aria-label', label)
  }
}

// What follows `:comment`.
const actions: Record<string, () => void> = {
  '': () => cards?.show(),
  next: () => cards?.step(1),
  previous: () => cards?.step(-1),
  accept: () => cards?.accept(),
  dismiss: () => cards?.dismiss(),
  reply: () => cards?.reply(),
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
        if (what === 'hide') toggle(editor)
        else if (actions[what]) actions[what]()
        else editor.notify('Use :comment with next, previous, accept, dismiss, reply, hide or clear.')
      },
    },
    'comment hide': {
      get label() {
        return shown() ? 'Hide comments' : 'Show comments'
      },
      leader: 'vh',
      get phrases() {
        return shown()
          ? 'hide comments, toggle comments, hide AI comments, turn off comments, clean view, close margin'
          : 'show comments, view comments, toggle comments, show hidden comments, turn on comments'
      },
      menu: { label: 'Comments', icon: 'MessageSquareText', pressed: () => shown() },
      run: toggle,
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
    'comment reply': {
      label: 'Reply to the comment at the cursor',
      phrases: 'answer comment, discuss comment, talk about this comment, ask about comment, disagree',
      run: actions.reply,
    },
    'comment clear': {
      label: 'Dismiss all comments in this note',
      phrases: 'delete all comments, remove all comments, clear comments, resolve all',
      run: actions.clear,
    },
  },
  extensions: (editor) => [
    ViewPlugin.define((view) => (cards = commentCards(view, editor, () => count()))),
    undoAccept,
  ],
  start(editor) {
    editor.comments.watch((path, open) => cards?.draw(path, open))
    editor.on('note.opened', () => cards?.opened())
    editor.on('settings.changed', ({ fields }) => {
      if (fields.includes('comments')) cards?.toggled()
    })
    shown = () => editor.settings.comments
    count = counter(editor)
    count()
    editor.onEscape(() => !!cards?.covers() && cards.close())
    return () => {
      cards = undefined
      count = () => {}
      shown = () => true
    }
  },
}
