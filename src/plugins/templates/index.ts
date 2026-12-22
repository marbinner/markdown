import type { FeatureCommand } from '../../core/commands'

export const template = {
  label: 'Insert a note template',
  phrases: 'use template, insert snippet, insert boilerplate, apply template',
  run(editor) {
    const paths = editor
      .notes()
      .map((note) => note.path)
      .filter((path) => path.startsWith('Templates/'))
    if (!paths.length) return editor.notify('Save a note in Templates/ to use it as a template.')
    editor.chooseNote(this.label, paths, (note) => editor.replaceSelection(note.text))
  },
} satisfies FeatureCommand
