import { StateField, type EditorState } from '@codemirror/state'
import { showTooltip, type EditorView, type Tooltip } from '@codemirror/view'
import type { Target } from '../../notebook/links'
import { labelOf } from '../../render/equations'
import { icon } from '../../ui/icons'

/** Finds a link around an offset in some Markdown. */
type Find = (text: string, offset: number) => Target | undefined

/** The lines around the cursor. A long note takes too long to read on every tap. */
function paragraph({ doc, selection }: EditorState) {
  const { head } = selection.main
  let first = doc.lineAt(head)
  let last = first
  while (first.number > 1 && last.number - first.number < 20 && first.text.trim())
    first = doc.line(first.number - 1)
  while (last.number < doc.lines && last.number - first.number < 40 && last.text.trim())
    last = doc.line(last.number + 1)
  return { text: doc.sliceString(first.from, last.to), offset: head - first.from }
}

// A finger cannot hold Ctrl. Offer to open the link that it has just tapped.
export const openButton = (find: Find, open: (target: Target) => void) =>
  StateField.define<Tooltip | null>({
    create: () => null,
    update(value, tr) {
      if (tr.docChanged || tr.state.readOnly) return null
      if (!tr.selection) return value
      const { empty, head } = tr.newSelection.main
      if (!empty) return null
      const { text, offset } = paragraph(tr.state)
      const target = find(text, offset)
      if (!target) return null
      // Leave the formulas above the line and the handle below the cursor alone.
      const gap = { x: 16, y: 4 }
      const create = (view: EditorView) => ({ dom: button(view, target, open), offset: gap })
      return { pos: head, create }
    },
    provide: (field) => showTooltip.from(field),
  })

function button(view: EditorView, target: Target, open: (target: Target) => void) {
  const dom = document.createElement('button')
  dom.type = 'button'
  dom.className = 'open-link'
  dom.append(icon('ArrowUpRight'), 'Open')
  const { url, path, heading } = { url: '', path: '', heading: '', ...target }
  dom.setAttribute('aria-label', 'Open ' + (url || labelOf(heading) || heading || path))
  // The cursor stays where it is until the click.
  dom.onmousedown = (event) => event.preventDefault()
  dom.onclick = () => {
    // The keyboard would cover half of what opens.
    view.contentDOM.blur()
    open(target)
  }
  return dom
}
