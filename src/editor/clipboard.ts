import type { EditorView } from '@codemirror/view'
import { getCM, Vim } from '@replit/codemirror-vim'
import { dataUrl } from '../render/export'
import { notify } from '../ui/ui'

function destination(text: string) {
  if (!/^https?:\/\/[^\s<>]+$/i.test(text)) return
  try {
    new URL(text)
    return text.replaceAll('(', '%28').replaceAll(')', '%29')
  } catch {
    return
  }
}

export function clipboard(view: EditorView, path: () => string) {
  function insert(markdown: string, from: number, to: number) {
    const cm = getCM(view)
    if (cm?.state.vim?.visualMode) Vim.handleKey(cm, '<Esc>', 'user')
    view.dispatch({
      changes: { from, to, insert: markdown },
      selection: { anchor: from + markdown.length },
      userEvent: 'input.paste',
      scrollIntoView: true,
    })
    view.focus()
  }
  // Normal-mode Ctrl V starts a Vim block. With text already selected,
  // leave the native paste shortcut to the browser so it sends a paste event.
  view.dom.addEventListener(
    'keydown',
    (e) => {
      if (
        e.key.toLowerCase() === 'v' &&
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        view.hasFocus &&
        getCM(view)?.state.vim?.visualMode
      )
        e.stopPropagation()
    },
    true,
  )
  view.dom.addEventListener(
    'paste',
    async (e) => {
      const data = e.clipboardData
      if (!data || !(e.target instanceof Node && view.contentDOM.contains(e.target))) return
      const { doc, selection } = view.state
      const { from, to, empty } = selection.main
      const image = [...data.files].find((file) => /^image\/(png|jpeg|gif|webp)$/.test(file.type))
      if (image) {
        e.preventDefault()
        e.stopPropagation()
        const target = path()
        try {
          const src = await dataUrl(image)
          if (path() !== target || view.state.doc !== doc)
            return notify('Note changed. Paste the image again.')
          insert('![Image](' + src + ')', from, to)
        } catch {
          notify('Could not read this image.')
        }
        return
      }
      if (empty || selection.ranges.length !== 1) return
      const link = destination(data.getData('text/plain').trim())
      if (!link) return
      e.preventDefault()
      e.stopPropagation()
      const label = doc.sliceString(from, to).replace(/[\[\]\\]/g, '\\$&')
      insert('[' + label + '](' + link + ')', from, to)
    },
    true,
  )
}
