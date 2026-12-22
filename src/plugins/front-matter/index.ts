import { StateField, type Text } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import style from './style.css?inline'
import { frontMatterLines } from './syntax'

// Markdown sees a heading in the last line. Keep the source quiet, too.
const line = Decoration.line({ class: 'front-matter-line' })
function mark(doc: Text) {
  const count = frontMatterLines((i) => (i < doc.lines ? doc.line(i + 1).text : undefined))
  return Decoration.set(Array.from({ length: count }, (_, i) => line.range(doc.line(i + 1).from)))
}
const quiet = StateField.define<DecorationSet>({
  create: ({ doc }) => mark(doc),
  update: (value, tr) => (tr.docChanged ? mark(tr.newDoc) : value),
  provide: (field) => EditorView.decorations.from(field),
})

export const frontMatter: Plugin = {
  id: 'front-matter',
  label: 'Front matter',
  description:
    'Shows the title, tags and other fields between two --- lines at the start of a note in small print, and leaves them out of exports.',
  style,
  extensions: () => quiet,
}
