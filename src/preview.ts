import { liveBlocks, rendered } from './live'
import type { Block } from './render'
import { EditorView } from '@codemirror/view'

export function preview(
  view: EditorView,
  error: (msg: string) => void,
  outline: (blocks: Block[]) => void,
) {
  const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
  let serial = 0,
    busy = false,
    timer = 0,
    last: Block[] | undefined
  let queued: { id: number; text: string; macros: string } | undefined
  let waiting: { ok: () => void; fail: (e: Error) => void }[] = []
  function run() {
    if (!queued || busy) return
    busy = true
    worker.postMessage(queued)
    queued = undefined
  }
  function update(text: string, macros: string) {
    last = undefined
    queued = { text, macros, id: ++serial }
    if (!timer)
      timer = window.setTimeout(() => {
        timer = 0
        run()
      }, 30)
  }
  function ready(): Promise<void> {
    if (!queued && !busy) return Promise.resolve()
    run()
    return new Promise((ok, fail) => waiting.push({ ok, fail }))
  }
  function fail(message: string) {
    busy = false
    view.dispatch({ effects: rendered.of([]) })
    outline([])
    error(message)
    waiting.splice(0).forEach((w) => w.fail(new Error(message)))
  }
  worker.onerror = () => fail('Could not load preview. Reload when connected.')
  worker.onmessage = ({ data }) => {
    busy = false
    if (data.id !== serial) {
      run()
      return
    }
    if (data.error) {
      fail(data.error)
      return
    }
    const next: Block[] = data.blocks
    last = next
    outline(next)
    // The first inline render changes the height of the whole document.
    // Reapply the restored cursor once, without moving the view as edits arrive.
    const { enabled, all } = view.state.field(liveBlocks)
    const head = view.state.selection.main.head
    view.dispatch({
      effects:
        enabled && !all && head
          ? [rendered.of(next), EditorView.scrollIntoView(head, { y: 'center' })]
          : rendered.of(next),
    })
    waiting.splice(0).forEach((w) => w.ok())
  }

  // Only build the full document for export or printing. The editor itself
  // mounts just the inline blocks in CodeMirror's viewport.
  function markup() {
    return last?.map((block) => block.html).join('')
  }
  async function html() {
    const requested = serial
    await ready()
    if (requested !== serial) throw new Error('Note changed during rendering. Try exporting again.')
    const result = markup()
    if (result === undefined) throw new Error('Could not render this note. Try exporting Markdown.')
    return result
  }
  let printed: HTMLElement | undefined
  window.addEventListener('beforeprint', () => {
    const content = markup()
    printed = document.createElement('article')
    if (content === undefined) printed.textContent = view.state.doc.toString()
    else printed.innerHTML = content
    document.body.append(printed)
  })
  window.addEventListener('afterprint', () => {
    printed?.remove()
    printed = undefined
  })
  return { update, html }
}
