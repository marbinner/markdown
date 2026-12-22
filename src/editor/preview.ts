import { editorEvents } from '../core/events'
import { settings } from '../core/config'
import { allMacros } from '../core/macros'
import { logProblem } from '../core/problems'
import { activePlugins, pluginStyles } from '../core/syntax'
import { equationsOf } from '../render/equations'
import { renderFences } from '../render/fences'
import { fitToPage, mountPage } from '../render/paper'
import { liveBlocks, rendered } from './live'
import type { Block, documentRenderer, RenderInput } from '../render/render'
import { notify } from '../ui/ui'
import { EditorView } from '@codemirror/view'

/** The blocks that changed, nothing if that failed, or what went wrong. */
type Reply = (Block | null)[] | null | { where: string; error: unknown }

// Only one render is in flight. A blocked or failed worker falls back to
// the same parser the chat uses, without interrupting editing or export.
function backgroundRenderer() {
  let worker: Worker | undefined
  let previous: Block[] = []
  let fallback: ReturnType<typeof documentRenderer> | undefined
  return async (input: RenderInput) => {
    if (!fallback) {
      try {
        worker ??= new Worker(new URL('../render/render.worker.ts', import.meta.url), {
          type: 'module',
        })
        const current = worker
        return await new Promise<Block[] | null>((resolve, reject) => {
          current.onmessage = ({ data }: MessageEvent<Reply>) => {
            if (data && 'where' in data) return logProblem(data.where, data.error)
            // Always advance the worker baseline, even for superseded requests.
            previous = data?.map((block, i) => block ?? previous[i]) ?? []
            resolve(data ? previous : null)
          }
          current.onmessageerror = reject
          current.onerror = (event) => {
            event.preventDefault()
            reject(event)
          }
          current.postMessage(input)
        })
      } catch (error) {
        logProblem('The preview worker failed', error)
        worker?.terminate()
        worker = undefined
        fallback = (await import('../render/render')).documentRenderer()
      }
    }
    return fallback(input)
  }
}

export function preview(view: EditorView, text: () => string) {
  const render = backgroundRenderer()
  let pending: RenderInput | undefined
  let running: Promise<void> | undefined
  let last: Block[] | undefined
  const listeners = new Set<(blocks: readonly Block[]) => void>()
  let timer = 0
  let revision = 0
  let failing = false
  // The equation being edited, if it is broken but still counts as numbered.
  let held: { line: number; endLine: number } | undefined
  const sheet = document.head.appendChild(document.createElement('style'))

  function display(next: Block[]) {
    // Together with the blocks, so that these never appear without their styles.
    const styles = pluginStyles()
    if (sheet.textContent !== styles) sheet.textContent = styles
    for (const listener of [...listeners]) listener(next)
    held = undefined
    for (const block of next)
      for (const { line, endLine, held: holds } of equationsOf(block))
        if (holds) held = { line: block.line + line, endLine: block.line + endLine }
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
    release()
  }
  async function drain() {
    while (pending) {
      const request = pending
      pending = undefined
      const blocks = await render(request).catch((error) => {
        logProblem('Preview failed', error)
        return null
      })
      if (pending) continue // Never replace newer edits with a stale render.
      if (blocks?.some((b) => b.fence)) await renderFences(blocks)
      if (pending) continue
      last = blocks ?? undefined
      display(blocks ?? [])
      // Once is enough, since this happens again with every key.
      if (!blocks && !failing)
        notify('Formatting is not available right now. Your text is safe. Reload the page to try again.')
      failing = !blocks
    }
  }
  function ready() {
    clearTimeout(timer)
    timer = 0
    running ??= drain().finally(() => {
      running = undefined
    })
    return running
  }
  const cursor = () => view.state.doc.lineAt(view.state.selection.main.head).number - 1
  function update(editing = true) {
    last = undefined
    revision++
    pending = {
      text: text(),
      macros: allMacros(),
      plugins: activePlugins(),
      numbered: settings.numbered,
      draft: view.state.field(liveBlocks).draft,
      cursor: editing ? cursor() : undefined,
    }
    if (!timer && !running) timer = window.setTimeout(ready, 20)
  }

  // The caret can also leave a broken equation while its render is under way.
  function release() {
    if (held && (cursor() < held.line || cursor() >= held.endLine)) update()
  }

  // Only build the full document for export or printing. The editor itself
  // mounts just the inline blocks in CodeMirror's viewport.
  function markup() {
    return last?.map((block) => block.html).join('')
  }
  async function html() {
    // Not everything counts here that counts while editing.
    if (held || !last) update(false)
    const requested = revision
    await ready()
    if (requested !== revision) throw new Error('Note changed during rendering. Try exporting again.')
    const result = markup()
    if (result === undefined) throw new Error('Could not render this note. Try exporting Markdown.')
    return result
  }
  let printed: HTMLElement | undefined
  window.addEventListener('beforeprint', () => {
    const content = markup()
    printed = mountPage(content ?? '')
    if (content === undefined) printed.textContent = view.state.doc.toString()
    fitToPage(printed)
  })
  window.addEventListener('afterprint', () => {
    printed?.remove()
    printed = undefined
  })
  editorEvents.on('note.opened', () => update())
  editorEvents.on('document.changed', () => update())
  editorEvents.on('selection.changed', () => {
    if (last) release()
  })
  editorEvents.on('settings.changed', ({ fields }) => {
    if (fields.some((field) => field === 'macros' || field === 'numbered' || field === 'plugins'))
      update()
  })
  editorEvents.on('macros.changed', () => update())
  // Listeners get the current blocks right away and again after each render.
  function onRender(listener: (blocks: readonly Block[]) => void) {
    listeners.add(listener)
    if (last) listener(last)
    return () => {
      listeners.delete(listener)
    }
  }
  return { html, onRender }
}
