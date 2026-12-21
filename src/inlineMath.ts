import { syntaxTree } from '@codemirror/language'
import { Facet, type EditorState } from '@codemirror/state'
import { repositionTooltips, showTooltip, type EditorView, type TooltipView } from '@codemirror/view'
import { settings } from './config'
import { liveBlocks } from './live'
import type { mathRenderer } from './math'

function expressionAtCursor(state: EditorState) {
  const live = state.field(liveBlocks)
  const { main, ranges } = state.selection
  if (!live.enabled || live.preview.size || ranges.length !== 1 || !main.empty) return null
  const line = state.doc.lineAt(main.head)
  const text = line.text
  const cursor = main.head - line.from
  if (!cursor || (!text.includes('$') && !text.includes('\\('))) return null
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
  if (literal(cursor - 1)) return null

  // Consume escapes and runs of dollars together. In a closed expression
  // include both sides of the caret. In a draft stop at the caret so the
  // rest of the sentence never becomes part of the preview.
  let open: { from: number; close: string } | undefined
  for (const match of text.matchAll(/\\.|\$+/g)) {
    const mark = match[0]
    const at = match.index
    if (mark !== '$' && mark !== '\\(' && mark !== '\\)') continue
    if (at >= cursor && !open) break
    if (literal(at)) continue
    if (open) {
      if (mark !== open.close) continue
      if (mark !== '$' || (!/\s/.test(text[at - 1]) && !/\w/.test(text[at + 1] ?? ''))) {
        if (open.from <= cursor && cursor <= at) return text.slice(open.from, at)
        open = undefined
        continue
      }
      if (at >= cursor) break
      open = undefined
    }
    if (mark === '\\(') open = { from: at + 2, close: '\\)' }
    if (
      mark === '$' &&
      !/\w/.test(text[at - 1] ?? '') &&
      (cursor === at + 1 || !/\s/.test(text[at + 1] ?? ''))
    )
      open = { from: at + 1, close: '$' }
  }
  if (!open || cursor < open.from) return null
  const draft = text.slice(open.from, cursor)
  // Suppress likely prices in prose, but keep products such as "$2 x" live.
  if (open.close === '$' && /^\d[\d,.]*\s+[a-z]{2,}\b/i.test(draft)) return null
  return draft
}

const expression = Facet.define<string | null, string | null>({ combine: ([value]) => value })

function createPreview(view: EditorView): TooltipView {
  const dom = document.createElement('div')
  dom.className = 'inline-math-preview'
  dom.setAttribute('role', 'tooltip')
  dom.setAttribute('aria-label', 'Inline equation preview')
  dom.hidden = true
  const offset = { x: 0, y: 6 }
  let last: string | undefined
  let macros: string | undefined
  let render: ReturnType<typeof mathRenderer> | undefined
  async function draw() {
    const source = view.state.facet(expression)
    if (source === null) return
    const definitions = settings.macros.join('\n')
    if (last === source && definitions === macros) return
    if (!render || definitions !== macros) {
      // Leave KaTeX off the editor's startup path and ignore late loads.
      const math = await import('./math').catch(() => null)
      if (!math || !dom.isConnected || view.state.facet(expression) !== source) return
      render = math.mathRenderer(definitions)
      macros = definitions
    }
    last = source
    const html = render.draft(source, false)
    dom.hidden = !html
    dom.innerHTML = html ?? ''
    repositionTooltips(view)
  }
  return {
    dom,
    offset,
    getCoords(pos) {
      offset.x = -dom.offsetWidth / 2
      return view.coordsAtPos(pos)!
    },
    positioned() {
      // An unbreakable run can be wider than a phone. Keep the newest terms visible.
      dom.scrollLeft = dom.scrollWidth
    },
    mount: draw,
    update: draw,
  }
}

export const inlineMath = [
  expression.compute(['doc', 'selection', liveBlocks], expressionAtCursor),
  showTooltip.compute([expression, 'selection'], (state) =>
    state.facet(expression) === null
      ? null
      : {
          pos: state.selection.main.head,
          above: true,
          create: createPreview,
        },
  ),
]
