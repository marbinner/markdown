import { ViewPlugin } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import { linkCard } from './card'
import './style.css'

let card: ReturnType<typeof linkCard> | undefined

export const linkPreviews: Plugin = {
  id: 'link-previews',
  label: 'Link previews',
  description: 'Shows the theorem, equation or note behind a link while the mouse rests on it.',
  commands: {
    peek: {
      label: 'Preview the link at the cursor',
      vim: 'K',
      phrases:
        'peek, hover, show theorem, show equation, look up reference, quick look, preview note, link card',
      run: () => card?.show(),
    },
  },
  extensions: (editor) => ViewPlugin.define((view) => (card = linkCard(view, editor))),
  start: (editor) => editor.onEscape(() => !!card?.close()),
}
