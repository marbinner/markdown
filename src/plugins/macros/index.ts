import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { readDefinitions } from '../../render/definitions'
import { macroList } from './list'

const file = 'Macros.md'
const intro = [
  '# Macros',
  'One definition per line, such as `\\R = \\mathbb{R}` or `\\newcommand{\\norm}[1]{\\lVert #1 \\rVert}`. They work in all your notes and in chat, and win over those in `config.json`.',
  '```tex\n',
].join('\n\n')

// Start with the macros in config.json, so that they travel with the notes.
function open(editor: PluginEditor) {
  const text = intro + editor.settings.macros.join('\n')
  editor.create(file, text + '\n```\n', { cursor: text.length })
}

export const macros: Plugin = {
  id: 'macros',
  label: 'Macros note',
  description: 'Uses the TeX macros you define in the note Macros.md, on every device you sync.',
  commands: {
    macros: {
      label: 'Open your TeX macros',
      phrases:
        'define macro, add macro, edit macros, math macros, latex macros, newcommand, custom commands, latex preamble, math shorthand',
      run: open,
    },
  },
  extensions(editor) {
    const list = macroList(editor, file)
    // Saves follow every edit, here or elsewhere, and everything that sync brings.
    function read() {
      const note = editor.notes().find(({ path }) => path === file)
      const found = readDefinitions(note?.text ?? '')
      editor.defineMacros(found.definitions.map(({ name, body }) => name + ' = ' + body))
      list.show(found)
    }
    read()
    editor.on('note.persisted', ({ path }) => {
      if (path === file) read()
    })
    return list.extension
  },
}
