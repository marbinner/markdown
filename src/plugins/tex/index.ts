import { Prec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import { labelSuggestions } from './labels'
import { pairs } from './pairs'
import { suggestions } from './suggestions'
import { tab } from './tab'
import { addTextObjects } from './textObjects'

export const tex: Plugin = {
  id: 'tex',
  label: 'Fast math typing',
  description:
    'Suggests TeX commands, environments and labels, closes brackets and dollars, and adds i$ and a$ to Vim.',
  extensions: () => [pairs, Prec.highest(keymap.of([{ key: 'Tab', run: tab }]))],
  start(editor) {
    for (const suggest of [...suggestions, labelSuggestions(editor)]) editor.complete(suggest)
    return addTextObjects()
  },
}
