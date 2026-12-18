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

function replacements(doc: Text, blocks: Block[]) {
  const ranges = []
  for (const { line, endLine, html } of blocks) {
    if (!endLine || endLine <= line || endLine > doc.lines || !html.trim()) continue
    const from = doc.line(line + 1).from
    // Markdown-it includes trailing blank lines on some lists. They remain
    // editable separators between blocks, even when the list is rendered.
    let last = endLine
    while (last > line + 1 && !doc.line(last).text.trim()) last--
    const to = doc.line(last).to
    if (to <= from) continue
    const widget = new RenderedBlock(html, to - from)
    ranges.push(Decoration.replace({ block: true, widget }).range(from, to))
  }
  return Decoration.set(ranges)
}

type LiveState = { enabled: boolean; all: DecorationSet | null; visible: DecorationSet }

// Block replacements must be supplied directly by editor state so that
// CodeMirror can measure variable-height equations before drawing the viewport.
export const liveBlocks = StateField.define<LiveState>({
  create: () => ({
    enabled: settings.layout === 'live',
    all: null,
    visible: Decoration.none,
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
    return { enabled, all, visible }
  },
  provide: (field) => EditorView.decorations.from(field, (s) => s.visible),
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
