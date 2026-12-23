import { editorEvents } from '../core/events'
import { settings } from '../core/config'
import { allMacros } from '../core/macros'
import { logProblem } from '../core/problems'
import { activePlugins, pluginStyles } from '../core/syntax'
import { readAhead } from '../notebook/labels'
import type { Note } from '../notebook/notebook'
import { backgroundRenderer } from '../render/background'
import { elsewhere, outsideLabels } from '../render/elsewhere'
import { equationsOf, fillOutside, type Elsewhere } from '../render/equations'
import { renderFences } from '../render/fences'
import { fitToPage, mountPage } from '../render/paper'
import { drawing } from './drawing'
import { liveBlocks, rendered } from './live'
import type { Block, Lines, RenderInput } from '../render/render'
import { notify } from '../ui/ui'
import { EditorView } from '@codemirror/view'

const sameAnswers = (a: Elsewhere, b: Elsewhere) => JSON.stringify([...a]) === JSON.stringify([...b])
const pause = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, time))

export function preview(view: EditorView, current: () => Note, notes: () => Note[]) {
  const { render, look } = backgroundRenderer()
  const rules = () => ({
    macros: allMacros(),
    plugins: activePlugins(),
    numbered: settings.numbered,
  })
  const others = elsewhere(notes, rules, look)
  let pending: RenderInput | undefined
  let running: Promise<void> | undefined
  /** The last render. References to other notes are still open in it. */
  let last: Block[] | undefined
  let shown: Elsewhere = new Map()
  let ahead: Promise<void> | undefined
  const listeners = new Set<(blocks: readonly Block[]) => void>()
  let timer = 0
  let revision = 0
  let failing = false
  // The equation being edited, if it is broken but still counts as numbered.
  let held: { line: number; endLine: number } | undefined
  const sheet = document.head.appendChild(document.createElement('style'))

  const answersFor = (blocks: readonly Block[], path = current().path, beside?: string) =>
    others.answers(outsideLabels(blocks), path, beside)
  /**
   * Read the notes that these blocks refer to. It only takes a moment, unless
   * there are very many or one is very long. Tells whether that still goes on.
   */
  async function readOthers(blocks: readonly Block[], path = current().path, beside?: string) {
    ahead ??= readAhead(notes())
    const names = outsideLabels(blocks)
    if (!names.length) return false
    const reading = ahead.then(() => others.update(names, path, beside))
    return Promise.race([reading.then(() => false), pause(100).then(() => true)])
  }
  function display(blocks: Block[]) {
    shown = answersFor(blocks)
    const next = blocks.map((block) => fillOutside(block, shown))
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
      const late = await readOthers(blocks ?? [])
      if (pending) continue
      last = blocks ?? undefined
      display(blocks ?? [])
      if (late) void refresh()
      // Once is enough, since this happens again with every key.
      if (!blocks && !failing)
        notify('Could not format this note. Its text is safe. Reload the page to try again.')
      failing = !blocks
    }
  }
  /** Show what has changed in other notes since. */
  async function refresh() {
    const blocks = last
    if (!blocks?.some(({ outside }) => outside)) return
    await others.update(outsideLabels(blocks), current().path)
    if (blocks === last && !sameAnswers(answersFor(blocks), shown)) display(blocks)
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
      ...rules(),
      text: current().text,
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
  const markup = (blocks: readonly Block[], answers = answersFor(blocks)) =>
    blocks.map((block) => fillOutside(block, answers).html).join('')
  async function html() {
    // Not everything counts here that counts while editing.
    if (held || !last) update(false)
    const requested = revision
    await ready()
    if (last) await others.update(outsideLabels(last), current().path)
    if (requested !== revision) throw new Error('Note changed during rendering. Try exporting again.')
    if (!last) throw new Error('Could not render this note. Try exporting Markdown.')
    return markup(last)
  }
  /**
   * Draw some lines of any note as they look there, ready to stand elsewhere on
   * the page. Its links lead nowhere, unless `links` asks for some that work.
   * Leave the path empty for a text of its own. Nothing gets a number then, and
   * `beside` tells which note it is about.
   */
  async function draw(
    { path, text }: Pick<Note, 'path' | 'text'>,
    only: Lines,
    { links = false, beside }: { links?: boolean; beside?: string } = {},
  ) {
    const { blocks } = await look({ ...rules(), ...(!path && { numbered: false }), text, only })
    await Promise.all([renderFences(blocks), readOthers(blocks, path, beside)])
    return drawing(markup(blocks, answersFor(blocks, path, beside)), links)
  }
  /** What the references in a text of its own show, `beside` the note it is about. This can take a moment. */
  async function references(blocks: readonly Block[], beside?: string) {
    const names = outsideLabels(blocks)
    await (ahead ??= readAhead(notes()))
    await others.update(names, '', beside)
    return others.answers(names, '', beside)
  }
  let printed: HTMLElement | undefined
  window.addEventListener('beforeprint', () => {
    printed = mountPage(last ? markup(last) : '')
    if (!last) printed.textContent = view.state.doc.toString()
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
  // Sync can bring many notes at once.
  let refreshing = 0
  editorEvents.on('note.persisted', ({ path }) => {
    if (path === current().path) return
    clearTimeout(refreshing)
    refreshing = window.setTimeout(refresh, 100)
  })
  // Listeners get the current blocks right away and again after each render.
  function onRender(listener: (blocks: readonly Block[]) => void) {
    listeners.add(listener)
    if (last) listener(last.map((block) => fillOutside(block, shown)))
    return () => {
      listeners.delete(listener)
    }
  }
  return { html, draw, references, onRender }
}
