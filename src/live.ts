import {
  EditorSelection,
  StateEffect,
  StateField,
  type SelectionRange,
  type Text,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import type { Block } from './render'
import { settings } from './config'

export const rendered = StateEffect.define<Block[]>()
export const liveMode = StateEffect.define<boolean>()

// Resolve a click against the original Markdown. Prefer the equation source
// over KaTeX's visual glyphs, which don't correspond to document offsets.
function clickOffset(event: MouseEvent, source: string) {
  const target = event.target as Element
  const math = target.closest('.katex')?.querySelector('annotation')?.textContent
  if (math) {
    const at = source.indexOf(math)
    if (at >= 0) return at
  }
  const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY)
  if (caret?.offsetNode.nodeType === Node.TEXT_NODE && target.contains(caret.offsetNode)) {
    const text = caret.offsetNode.textContent ?? ''
    const at = source.indexOf(text)
    if (at >= 0) return at + caret.offset
    // A soft break may render as a space or a newline.
    const left = text.slice(0, caret.offset).search(/\S*$/)
    const word = text.slice(left).match(/^\S+/)?.[0]
    if (word && source.includes(word)) return source.indexOf(word) + caret.offset - left
  }
  return source.match(/^(?:\$\$|\\\[)\s*/)?.[0].length ?? 0
}

class RenderedBlock extends WidgetType {
  constructor(
    readonly html: string,
    readonly length: number,
    readonly math?: Block['math'],
  ) {
    super()
  }
  override get estimatedHeight() {
    return 2 * settings.fontSize
  }
  override eq(other: RenderedBlock) {
    return this.length === other.length && this.html === other.html
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'live-block'
    // Same restricted Markdown/KaTeX output used for export.
    el.innerHTML = this.html
    for (const node of el.querySelectorAll('[id]')) node.removeAttribute('id')
    for (const link of el.querySelectorAll('a')) link.removeAttribute('href')
    for (const img of el.querySelectorAll('img')) {
      img.draggable = false
      img.onload = () => view.requestMeasure()
    }
    el.onmousedown = (e) => e.preventDefault()
    el.onclick = (event) => {
      event.preventDefault()
      const from = view.posAtDOM(el)
      const source = view.state.sliceDoc(from, from + this.length)
      const head = from + clickOffset(event, source)
      const anchor = event.shiftKey ? view.state.selection.main.anchor : head
      view.dispatch({ selection: { anchor, head }, scrollIntoView: true, userEvent: 'select.pointer' })
      view.focus()
    }
    return el
  }
}

// A point widget follows the active display source. It is editor-only:
// speculative completions never enter the document, clipboard or exports.
export class MathPreview extends WidgetType {
  constructor(readonly html: string) {
    super()
  }
  override eq(other: MathPreview) {
    return this.html === other.html
  }
  toDOM() {
    const el = document.createElement('div')
    el.className = 'live-block math-preview'
    el.setAttribute('aria-label', 'Equation preview')
    el.innerHTML = this.html
    return el
  }
}

function replacements(doc: Text, blocks: Block[]) {
  const ranges = []
  for (const { line, endLine, html, math } of blocks) {
    if (!endLine || endLine <= line || endLine > doc.lines || !html.trim()) continue
    const from = doc.line(line + 1).from
    // Markdown-it includes trailing blank lines on some lists. They remain
    // editable separators between blocks, even when the list is rendered.
    let last = endLine
    while (last > line + 1 && !doc.line(last).text.trim()) last--
    const to = doc.line(last).to
    if (to <= from) continue
    const widget = new RenderedBlock(html, to - from, math)
    ranges.push(Decoration.replace({ block: true, widget }).range(from, to))
  }
  return Decoration.set(ranges)
}

type LiveState = {
  enabled: boolean
  all: DecorationSet | null
  visible: DecorationSet
  preview: DecorationSet
}

// Block replacements must be supplied directly by editor state so that
// CodeMirror can measure variable-height equations before drawing the viewport.
export const liveBlocks = StateField.define<LiveState>({
  create: () => ({
    enabled: settings.layout === 'live',
    all: null,
    visible: Decoration.none,
    preview: Decoration.none,
  }),
  update(value, tr) {
    let { enabled, all } = value
    if (tr.docChanged && all) {
      // Only check blocks near the edit. CodeMirror can shift the rest of the
      // rendered document without visiting every block on each keystroke.
      let first = tr.startState.doc.length,
        last = 0
      tr.changes.iterChangedRanges((from, to) => {
        first = Math.min(first, from)
        last = to
      })
      all = all
        .update({
          filterFrom: first,
          filterTo: last,
          filter: (start, end) => !tr.changes.touchesRange(start, end),
        })
        .map(tr.changes)
    }
    for (const effect of tr.effects) {
      if (effect.is(rendered)) all = replacements(tr.newDoc, effect.value)
      if (effect.is(liveMode)) enabled = effect.value
    }
    if (all === value.all && enabled === value.enabled && (!enabled || !tr.selection)) return value
    const selected = tr.newSelection.ranges
    const visible =
      enabled && all
        ? all.update({
            filterFrom: selected[0].from,
            filterTo: selected[selected.length - 1].to,
            filter: (start, end) => !selected.some(({ from, to }) => from <= end && to >= start),
          })
        : Decoration.none
    let preview = Decoration.none
    if (enabled && all && selected.length === 1 && selected[0].empty) {
      const head = selected[0].head
      if (tr.docChanged) preview = value.preview.map(tr.changes)
      else
        all.between(Math.max(head - 1, 0), head, (_from, to, deco) => {
          const widget = deco.spec.widget as RenderedBlock
          const math = widget.math
          if (!math || (head > to && !(math.open && tr.newDoc.lineAt(head).length === 0))) return
          const html = math.preview ?? widget.html
          if (!html.includes('katex-display')) return
          preview = Decoration.set([
            Decoration.widget({ block: true, side: 1, widget: new MathPreview(html) }).range(
              Math.max(to, head),
            ),
          ])
        })
    }
    return { enabled, all, visible, preview }
  },
  provide: (field) => [
    EditorView.decorations.from(field, (s) => s.visible),
    EditorView.decorations.from(field, (s) => s.preview),
  ],
})

// CodeMirror normally skips block widgets on vertical moves. A live block
// represents editable lines, including the intermediate steps of counted Vim
// motions. Bound each visual step to at most one underlying source line.
export class MarkdownView extends EditorView {
  override moveVertically(start: SelectionRange, forward: boolean, distance?: number) {
    const next = super.moveVertically(start, forward, distance)
    if (distance != null || !this.state.field(liveBlocks).enabled) return next
    const doc = this.state.doc
    const line = doc.lineAt(start.head)
    const adjacent = line.number + (forward ? 1 : -1)
    if (adjacent < 1 || adjacent > doc.lines) return next
    const target = doc.line(adjacent)
    if (forward ? next.head < target.from : next.head > target.to) return next
    const block = this.state.field(liveBlocks).visible.iter(target.from)
    if (next.head >= target.from && next.head <= target.to && (!block.value || block.from > target.from))
      return next
    // Arrow keys remember an x coordinate in pixels across short lines.
    // The target has no measurable source text until we move into it.
    const goal = start.goalColumn ?? next.goalColumn
    const origin = goal == null ? null : this.coordsAtPos(line.from)
    const column =
      origin && goal != null
        ? Math.max(
            0,
            Math.round(
              (goal + this.contentDOM.getBoundingClientRect().left - origin.left) /
                this.defaultCharacterWidth,
            ),
          )
        : start.head - line.from
    return EditorSelection.cursor(
      Math.min(target.from + column, target.to),
      forward ? 1 : -1,
      undefined,
      goal,
    )
  }
}
