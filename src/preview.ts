import { settings } from './config'
import { liveBlocks, rendered } from './live'
import type { Block } from './render'
import { EditorView } from '@codemirror/view'

export function preview(article: HTMLElement, view: EditorView, error: (msg: string) => void) {
  const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
  const pane = article.parentElement!
  let serial = 0,
    busy = false,
    timer = 0,
    last: Block[] = []
  let queued: { id: number; text: string; macros: string } | undefined
  let waiting: { ok: () => void; fail: (e: Error) => void }[] = []
  function run() {
    if (!queued || busy) return
    busy = true
    worker.postMessage(queued)
    queued = undefined
  }
  function update(text: string, macros: string) {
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
    // Leave the common suffix in place when paragraphs are inserted or removed.
    let end = last.length,
      newEnd = next.length
    while (end && newEnd && last[end - 1].html === next[newEnd - 1].html) {
      end--
      newEnd--
    }
    while (end > newEnd) {
      article.children[--end].remove()
    }
    for (let i = 0; i < next.length; i++) {
      let node = article.children[i] as HTMLElement
      if (i >= end && i < newEnd) {
        node = document.createElement('div')
        article.insertBefore(node, article.children[i] || null)
      }
      if (i < newEnd && (i >= end || last[i].html !== next[i].html)) node.innerHTML = next[i].html
      if (last[i]?.line !== next[i].line || node.dataset.line === undefined || newEnd !== end)
        node.dataset.line = String(next[i].line)
    }
    last = next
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

  let from: HTMLElement | undefined,
    release = 0,
    frame = 0
  function sync(src: HTMLElement, dest: HTMLElement) {
    if (!settings.scrollSync || !dest.clientHeight || from === dest || frame) return
    from = src
    clearTimeout(release)
    release = window.setTimeout(() => (from = undefined), 120)
    frame = requestAnimationFrame(() => {
      frame = 0
      const a = view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight
      const b = pane.scrollHeight - pane.clientHeight
      if (a <= 0 || b <= 0) return
      // Map scroll offsets through the matching source blocks, pinning both ends.
      const reverse = src === pane
      const top = src.scrollTop
      let x = 0,
        y = 0,
        xx = reverse ? b : a,
        yy = reverse ? a : b
      for (const el of article.children as HTMLCollectionOf<HTMLElement>) {
        const n = Number(el.dataset.line) + 1
        if (n > view.state.doc.lines) continue
        const left = view.lineBlockAt(view.state.doc.line(n).from).top
        const right = el.offsetTop - article.offsetTop
        if (left >= a || right >= b) break
        const [u, v] = reverse ? [right, left] : [left, right]
        if (u > top) {
          xx = u
          yy = v
          break
        }
        x = u
        y = v
      }
      dest.scrollTop = y + ((yy - y) * (top - x)) / Math.max(1, xx - x)
    })
  }
  view.scrollDOM.addEventListener('scroll', () => sync(view.scrollDOM, pane))
  pane.addEventListener('scroll', () => sync(pane, view.scrollDOM))
  async function reveal() {
    if (!settings.scrollSync) return
    try {
      await ready()
    } catch {
      return // The worker already reported the error.
    }
    if (!pane.clientHeight) return
    const line = view.state.doc.lineAt(view.state.selection.main.head).number - 1
    const nodes = Array.from(article.children) as HTMLElement[]
    const target = nodes.reverse().find((el) => Number(el.dataset.line) <= line)
    if (!target) return
    // Opening a preview follows the cursor without moving the editor's scroll position.
    from = view.scrollDOM
    clearTimeout(release)
    release = window.setTimeout(() => (from = undefined), 120)
    pane.scrollTop = target.offsetTop - pane.clientHeight * 0.28
  }
  return { update, ready, reveal }
}
