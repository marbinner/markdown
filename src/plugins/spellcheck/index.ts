import { Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'

export const spellcheck: Plugin = {
  id: 'spellcheck',
  label: 'Spelling',
  description: 'Underlines misspelled words with the spelling checker built into your browser.',
  enabled: false,
  extensions: () => Prec.highest(EditorView.contentAttributes.of({ spellcheck: 'true' })),
}
