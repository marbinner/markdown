import type { Plugin } from '../../core/plugin'
import style from './style.css?inline'

export const theorems: Plugin = {
  id: 'theorems',
  label: 'Theorems and notes',
  description:
    'Shows a quote that starts with [!theorem], [!proof], [!note] or another word as in a textbook, with its name and number.',
  style,
  commands: {
    theorem: {
      label: 'Insert a theorem',
      phrases:
        'theorem block, insert lemma, insert definition, insert proof, insert proposition, add corollary, callout, admonition, note block',
      // Vim can name another kind, as in :theorem lemma
      run(editor, kind = 'theorem') {
        const block = `> [!${kind}] \n> `
        editor.insertBlock(block + '\n', block.length)
      },
    },
  },
}
