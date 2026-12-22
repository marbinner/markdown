import { ViewPlugin, type EditorView } from '@codemirror/view'
import { getCM, Vim } from '@replit/codemirror-vim'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { dataUrl } from '../../render/export'

function destination(text: string) {
  if (!/^https?:\/\/[^\s<>]+$/i.test(text)) return
  try {
    new URL(text)
    return text.replaceAll('(', '%28').replaceAll(')', '%29')
  } catch {
    return
  }
}

function handlers(view: EditorView, editor: PluginEditor) {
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
  function keydown(e: KeyboardEvent) {
    if (
      e.key.toLowerCase() === 'v' &&
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      view.hasFocus &&
      getCM(view)?.state.vim?.visualMode
    )
      e.stopPropagation()
  }
  async function paste(e: ClipboardEvent) {
    const data = e.clipboardData
    if (!data || !(e.target instanceof Node && view.contentDOM.contains(e.target))) return
    const { doc, selection } = view.state
    const { from, to, empty } = selection.main
    const image = [...data.files].find((file) => /^image\/(png|jpeg|gif|webp)$/.test(file.type))
    if (image) {
      e.preventDefault()
      e.stopPropagation()
      const target = editor.position().path
      try {
        const src = await dataUrl(image)
        if (editor.position().path !== target || view.state.doc !== doc)
          return editor.notify('Note changed. Paste the image again.')
        insert('![Image](' + src + ')', from, to)
      } catch {
        editor.notify('Could not read this image.')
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
  }
  // Capture both events, so they arrive here before Vim sees them.
  view.dom.addEventListener('keydown', keydown, true)
  view.dom.addEventListener('paste', paste, true)
  return {
    destroy() {
      view.dom.removeEventListener('keydown', keydown, true)
      view.dom.removeEventListener('paste', paste, true)
    },
  }
}

export const paste: Plugin = {
  id: 'paste',
  label: 'Smart paste',
  description: 'Embeds pasted images and turns the selected text into a link when you paste an address.',
  extensions: (editor) => ViewPlugin.define((view) => handlers(view, editor)),
}
