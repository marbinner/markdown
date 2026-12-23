import type { Plugin, PluginCommand } from '../../core/plugin'
import style from './style.css?inline'

function insert(name: string, phrases: string): PluginCommand {
  return {
    label: 'Insert ' + name,
    phrases,
    // The palette picks a kind. Vim can also name another one, as in :theorem axiom
    run(editor, kind = 'theorem') {
      const block = `> [!${kind}] \n> `
      editor.insertBlock(block + '\n', block.length)
    },
  }
}

export const theorems: Plugin = {
  id: 'theorems',
  label: 'Theorems and notes',
  description:
    'Shows a quote that starts with [!theorem], [!proof], [!note] or another word as in a textbook, with its name and number.',
  style,
  commands: {
    theorem: insert('a theorem', 'theorem block, add theorem, state theorem'),
    'theorem definition': insert('a definition', 'definition block, add definition, define a term'),
    'theorem lemma': insert('a lemma', 'lemma block, add lemma'),
    'theorem proposition': insert('a proposition', 'proposition block, add proposition'),
    'theorem corollary': insert('a corollary', 'corollary block, add corollary'),
    'theorem proof': insert('a proof', 'proof block, add proof, write a proof'),
    'theorem example': insert('an example', 'example block, add example'),
    'theorem remark': insert('a remark', 'remark block, add remark'),
    'theorem note': insert('a note box', 'note block, callout, admonition'),
  },
}
