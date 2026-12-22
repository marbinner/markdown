import type { SelectionRange } from '@codemirror/state'
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'
import { getCM, Vim } from '@replit/codemirror-vim'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { dataUrl } from '../../render/export'
import { compact } from './compact'

function destination(text: string) {
  if (!/^https?:\/\/[^\s<>]+$/i.test(text)) return
  try {
    new URL(text)
    return text.replaceAll('(', '%28').replaceAll(')', '%29')
  } catch {
    return
  }
}

const isImage = ({ type }: File) => type.startsWith('image/')

function handlers(view: EditorView, editor: PluginEditor) {
  // Where images go once they are ready. People can keep typing until then.
  const targets = new Set<{ range: SelectionRange }>()
  let closed = false

  function insert(markdown: string, { from, to }: SelectionRange, select = true) {
    const cm = getCM(view)
    if (select && cm?.state.vim?.visualMode) Vim.handleKey(cm, '<Esc>', 'user')
    view.dispatch({
      changes: { from, to, insert: markdown },
      selection: select ? { anchor: from + markdown.length } : undefined,
      userEvent: 'input.paste',
      scrollIntoView: select,
    })
    if (select) view.focus()
  }
  async function embed(images: File[]) {
    if (view.state.readOnly) return editor.notify('Go back to editing to add an image.')
    const target = { range: view.state.selection.main }
    targets.add(target)
    try {
      const sources = await Promise.all(images.map(async (file) => dataUrl(await compact(file))))
      if (closed) return editor.notify('Another note is open now. Add the image again.')
      const { range } = target
      const markdown = sources.map((src) => `![Image](${src})`).join('\n\n')
      insert(markdown, range, view.state.selection.main.eq(range))
    } catch {
      editor.notify('Could not read this image.')
    } finally {
      targets.delete(target)
    }
  }
  /** On a phone this also offers the camera. */
  function choose() {
    const input = document.createElement('input')
    Object.assign(input, { type: 'file', accept: 'image/*', multiple: true, hidden: true })
    input.onchange = () => {
      input.remove()
      void embed([...input.files!])
    }
    input.oncancel = () => input.remove()
    // Safari forgets a field that is not on the page.
    document.body.append(input)
    input.click()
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
  function paste(e: ClipboardEvent) {
    const data = e.clipboardData
    if (!data || view.state.readOnly) return
    if (!(e.target instanceof Node && view.contentDOM.contains(e.target))) return
    const images = [...data.files].filter(isImage)
    if (images.length) {
      take(e)
      return void embed(images)
    }
    const { doc, selection } = view.state
    const { from, to, empty } = selection.main
    if (empty || selection.ranges.length !== 1) return
    const link = destination(data.getData('text/plain').trim())
    if (!link) return
    take(e)
    const label = doc.sliceString(from, to).replace(/[\[\]\\]/g, '\\$&')
    insert('[' + label + '](' + link + ')', selection.main)
  }
  function drop(e: DragEvent) {
    // Everything else is an import.
    const images = [...(e.dataTransfer?.files ?? [])].filter(isImage)
    if (!images.length) return
    take(e)
    view.dispatch({
      selection: { anchor: view.posAtCoords({ x: e.clientX, y: e.clientY }, false) },
      userEvent: 'select.pointer',
    })
    void embed(images)
  }
  // Without this, the browser leaves the editor and opens the file.
  function dragover(e: DragEvent) {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  }
  function take(e: Event) {
    e.preventDefault()
    e.stopPropagation()
  }
  // Capture both events, so they arrive here before Vim sees them.
  view.dom.addEventListener('keydown', keydown, true)
  view.dom.addEventListener('paste', paste, true)
  // These also happen beside the text, such as on the line numbers.
  view.dom.addEventListener('dragover', dragover)
  view.dom.addEventListener('drop', drop)
  return {
    drop,
    choose,
    update({ changes }: ViewUpdate) {
      for (const target of targets) target.range = target.range.map(changes, -1)
    },
    destroy() {
      closed = true
      view.dom.removeEventListener('keydown', keydown, true)
      view.dom.removeEventListener('paste', paste, true)
      view.dom.removeEventListener('dragover', dragover)
      view.dom.removeEventListener('drop', drop)
    },
  }
}

let page: ReturnType<typeof handlers> | undefined

export const paste: Plugin = {
  id: 'paste',
  label: 'Smart paste',
  description:
    'Embeds the images that you paste or drop, and turns the selected text into a link when you paste an address.',
  commands: {
    image: {
      label: 'Insert an image or a photo',
      phrases:
        'add picture, embed image, take a photo, camera, insert photo, attach image, upload picture, choose image file',
      run: () => page?.choose(),
    },
  },
  extensions: (editor) =>
    ViewPlugin.define((view) => (page = handlers(view, editor)), {
      eventHandlers: {
        // On the text, this has to come before CodeMirror inserts the file.
        drop(e) {
          this.drop(e)
        },
      },
    }),
}
