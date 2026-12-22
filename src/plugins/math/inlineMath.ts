import { syntaxTree } from '@codemirror/language'
import { Facet, type EditorState } from '@codemirror/state'
import { repositionTooltips, showTooltip, type EditorView, type TooltipView } from '@codemirror/view'
import { allMacros } from '../../core/macros'
import { liveBlocks } from '../../editor/live'
import type { mathRenderer } from '../../render/math'

type Equation = { from: number; to: number; source: string; open?: boolean }

function equationsOnLine(state: EditorState) {
  const live = state.field(liveBlocks)
  const { main, ranges } = state.selection
  if (!live.enabled || live.whole || live.pressed || live.preview.size) return null
  if (ranges.length !== 1 || !main.empty) return null
  const line = state.doc.lineAt(main.head)
  const text = line.text
  const cursor = main.head - line.from
  if (!text.includes('$') && !text.includes('\\(')) return null
  if (/^ {0,3}(?:\$\$|\\\[)/.test(text)) return null

  const tree = syntaxTree(state)
  function literal(at: number) {
    // Resolve in the outer Markdown tree, even in a highlighted code fence.
    for (let node = tree.resolve(line.from + at, 1); ;) {
      if (['InlineCode', 'FencedCode', 'CodeBlock', 'URL', 'HTMLBlock'].includes(node.name)) return true
      if (!node.parent) return false
      node = node.parent
    }
  }

  const equations: Equation[] = []
  let open: { from: number; close: string } | undefined
  // A draft only includes what was typed through the caret. A later opener
  // still gets its own preview, even before the draft has a closing mark.
  function draft(until: number) {
    if (!open || cursor > until || cursor < open.from + open.close.length || literal(cursor - 1)) return
    const source = text.slice(open.from + open.close.length, cursor)
    if (open.close === '$' && /^\d[\d,.]*\s+[a-z]{2,}\b/i.test(source)) return
    equations.push({ from: open.from, to: cursor, source, open: true })
  }
  // Consume escapes and runs of dollars together. Check each delimiter
  // against the Markdown tree so code and URLs never contribute equations.
  for (const match of text.matchAll(/\\.|\$+/g)) {
    const mark = match[0]
    const at = match.index
    if (mark !== '$' && mark !== '\\(' && mark !== '\\)') continue
    if (literal(at)) continue
    if (open && mark === open.close) {
      if (mark !== '$' || (!/\s/.test(text[at - 1]) && !/\w/.test(text[at + 1] ?? ''))) {
        equations.push({
          from: open.from,
          to: at + mark.length - 1,
          source: text.slice(open.from + mark.length, at),
          // At its end it still grows, even if the mark is there already.
          open: cursor === at,
        })
        open = undefined
        continue
      }
      draft(at)
      open = undefined
    }
    if (
      mark === '\\(' ||
      (mark === '$' &&
        !/\w/.test(text[at - 1] ?? '') &&
        (cursor === at + 1 || !/\s/.test(text[at + 1] ?? '')))
    ) {
      draft(at)
      open = { from: at, close: mark === '$' ? '$' : '\\)' }
    }
  }
  draft(text.length)
  if (!equations.length) return null
  return { equations, cursor }
}

type Preview = ReturnType<typeof equationsOnLine>
const preview = Facet.define<Preview, Preview>({ combine: ([value]) => value })

function createPreview(view: EditorView): TooltipView {
  const dom = document.createElement('div')
  dom.className = 'inline-math-preview'
  dom.setAttribute('role', 'tooltip')
  dom.setAttribute('aria-label', 'Inline equation preview')
  dom.hidden = true
  const offset = { x: 0, y: 6 }
  let last: Preview = null
  let macros: string | undefined
  let render: ReturnType<typeof mathRenderer> | undefined
  let nearest: HTMLElement | undefined
  async function draw() {
    const line = view.state.facet(preview)
    if (!line) return
    const definitions = allMacros()
    if (last === line && definitions === macros) return
    if (!render || definitions !== macros) {
      // Leave KaTeX off the editor's startup path and ignore late loads.
      const math = await import('../../render/math').catch(() => null)
      if (!math || !dom.isConnected || view.state.facet(preview) !== line) return
      render = math.mathRenderer(definitions)
      macros = definitions
      last = null
    }
    const { equations, cursor } = line
    // Reuse each rendered formula while the caret moves or a neighbor changes.
    while (dom.childElementCount > equations.length) dom.lastElementChild!.remove()
    nearest = undefined
    let distance = Infinity
    for (const [i, { source, from, to, open = false }] of equations.entries()) {
      let item = dom.children[i] as HTMLElement | undefined
      const before = last?.equations[i]
      if (!item || before?.source !== source || !!before.open !== open) {
        const { html, error } = render.draft(source, false, open)
        // A new message waits for a pause in typing. Only a new element does so.
        if (!item || item.dataset.error !== error) {
          const next = document.createElement('span')
          if (error) next.dataset.error = error
          if (item) item.replaceWith(next)
          else dom.append(next)
          item = next
        }
        item.hidden = !html
        item.innerHTML = html
      }
      if (item.hidden) continue
      const gap = Math.max(0, from - cursor, cursor - to)
      item.classList.toggle('active', gap === 0)
      if (gap < distance) {
        nearest = item
        distance = gap
      }
    }
    render.settle()
    last = line
    dom.hidden = !nearest
    repositionTooltips(view)
  }
  return {
    dom,
    offset,
    getCoords(pos) {
      const caret = view.coordsAtPos(pos)
      if (caret) {
        const width = dom.offsetWidth
        const right = document.documentElement.clientWidth - width - 8
        offset.x = Math.max(8, Math.min(caret.left - width / 2, right)) - caret.left
      }
      return caret!
    },
    positioned() {
      if (!nearest) return
      // Keep the relevant row visible when the equations wrap on a phone.
      dom.scrollTop = nearest.offsetTop - (dom.clientHeight - nearest.offsetHeight) / 2
      nearest.scrollLeft = nearest.scrollWidth
    },
    mount: draw,
    update: draw,
  }
}

export const inlineMath = [
  preview.compute(['doc', 'selection', liveBlocks], equationsOnLine),
  showTooltip.compute([preview, 'selection'], (state) =>
    state.facet(preview) === null
      ? null
      : {
          pos: state.selection.main.head,
          above: true,
          create: createPreview,
        },
  ),
]
