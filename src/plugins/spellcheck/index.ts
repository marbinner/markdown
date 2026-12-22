import { Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import { formulaAt, inCode } from '../../editor/math'

// The keyboard of a phone also corrects words and starts sentences with a
// capital. That is only welcome in sentences.
const attributes = EditorView.contentAttributes.compute(['doc', 'selection'], (state) => {
  const { head } = state.selection.main
  const prose = !formulaAt(state, head) && !inCode(state, head)
  return {
    spellcheck: 'true',
    autocorrect: prose ? 'on' : 'off',
    autocapitalize: prose ? 'sentences' : 'off',
  }
})

export const spellcheck: Plugin = {
  id: 'spellcheck',
  label: 'Spelling',
  description:
    'Underlines misspelled words with the spelling checker built into your browser. On a phone, the keyboard also corrects your sentences.',
  enabled: false,
  extensions: () => Prec.highest(attributes),
}
