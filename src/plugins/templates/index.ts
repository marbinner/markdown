import type { Plugin } from '../../core/plugin'
import { fillTemplate } from './fill'

const label = 'Insert a note template'

export const templates: Plugin = {
  id: 'templates',
  label: 'Templates',
  description:
    'Inserts any note you keep in the Templates folder, with the date, time, title, selection and cursor filled in.',
  commands: {
    template: {
      label,
      phrases: 'use template, insert snippet, insert boilerplate, apply template',
      run(editor) {
        const paths = editor
          .notes()
          .map((note) => note.path)
          .filter((path) => path.startsWith('Templates/'))
        if (!paths.length) return editor.notify('Save a note in Templates/ to use it as a template.')
        editor.chooseNote(label, paths, (note) => {
          const { path } = editor.position()
          const { text, cursor } = fillTemplate(note.text, { path, selection: editor.selection() })
          editor.replaceSelection(text, cursor)
        })
      },
    },
  },
}
