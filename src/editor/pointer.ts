import { EditorSelection, type EditorState, type Line } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { withMarks } from './align'
import { blockText, offsetAt, placeOf, showsText, type BlockText } from './blockText'
import { liveBlocks, pressed } from './live'

export type Point = { x: number; y: number }
export type Place = { pos: number; assoc: -1 | 1; inside?: number }
type RenderedBlock = { el: Element; from: number; to: number; text: BlockText }

const highlight = 'rendered-selection'
const lineMark = /^(?:[\s>]|(?:[-*+]|\d+[.)]|#+) )*/

// Let the mouse work on rendered text as it does on its source. CodeMirror
// follows the clicks and drags itself, once it knows which place in the note is
// under the pointer. The blocks only turn into source when the button is up, so
// that nothing moves on the way.
class Pointer {
  private readonly view: EditorView
  private blocks: RenderedBlock[] = []
  private press?: AbortController
  /** Where the button went down. */
  private start?: Place
  /** A second click means the same text, even if that has moved. */
  private click?: Point & { pos: number }
  private repeated = false
  touch = false

  constructor(view: EditorView) {
    this.view = view
  }

  /** The place in the note under the pointer, if the text there is rendered. */
  placeAt(point: Point, precise = true): Place | undefined {
    const { click, view } = this
    if (this.repeated && click && Math.hypot(click.x - point.x, click.y - point.y) < 4)
      return { pos: click.pos, assoc: 1 }
    let { x, y } = point
    if (!precise) {
      const { left, right } = view.contentDOM.getBoundingClientRect()
      x = Math.max(left + 1, Math.min(x, right - 1))
    }
    const block = this.blockAt(x, y)
    if (!block) return
    const { at, inside } = offsetAt(block.text, x, y)
    const pos = block.from + at
    return {
      pos,
      assoc: pos === block.to ? -1 : 1,
      inside: inside === undefined ? undefined : block.from + inside,
    }
  }

  private blockAt(x: number, y: number) {
    const el = document.elementFromPoint(x, y)?.closest('.rendered-block')
    if (!el || !this.view.contentDOM.contains(el)) return
    let block = this.blocks.find((block) => block.el === el)
    if (block) return block
    const { state } = this.view
    const start = this.view.posAtDOM(el)
    const { value, from, to } = state.field(liveBlocks).visible.iter(start)
    if (!value || from !== start) return
    block = { el, from, to, text: blockText(el, state.sliceDoc(from, to)) }
    this.blocks.push(block)
    return block
  }

  /** Returns true to keep CodeMirror out of it. */
  down(event: MouseEvent) {
    const { view } = this
    if (!view.state.field(liveBlocks).enabled) return false
    this.repeated = event.detail > 1
    this.start = this.placeAt(event)
    // A finger may be about to scroll, so wait for the click.
    if (this.touch || event.button) return !!this.start
    this.press?.abort()
    this.press = new AbortController()
    const { signal } = this.press
    // CodeMirror listens on the document and has to finish first.
    const up = () => this.up(event)
    window.addEventListener('mouseup', up, { signal })
    window.addEventListener('dragend', up, { signal })
    window.addEventListener('mousemove', ({ buttons }) => buttons || up(), { signal })
    view.dispatch({ effects: pressed.of(true) })
    return false
  }

  tap(event: MouseEvent) {
    const { view } = this
    const place = this.touch && this.placeAt(event)
    if (!place) return false
    const { pos, inside: head = pos } = place
    const anchor = event.shiftKey ? view.state.selection.main.anchor : head
    view.dispatch({ selection: { anchor, head }, effects: pressed.of(true) })
    this.settle(view.state.selection)
    view.focus()
    return true
  }

  private up({ x, y, detail }: MouseEvent) {
    this.press?.abort()
    this.repeated = false
    this.settle(this.selected())
    if (detail === 1) this.click = { x, y, pos: this.view.state.selection.main.head }
  }

  /** Select, and let the page follow. */
  private settle(selection: EditorSelection) {
    const { view } = this
    const { visible } = view.state.field(liveBlocks)
    const rendered = onRendered(view.state)
    // What was edited before turns back into text, which can be a lot shorter.
    // Keep the line or block with the cursor where it is, but leave small steps alone.
    const { from: line } = view.state.doc.lineAt(selection.main.head)
    let from = line
    visible.between(line, line, (start) => void (from = Math.min(from, start)))
    const top = () => view.coordsAtPos(from, 1)?.top ?? 0
    const before = top()
    view.dispatch({
      // Set it even if it is the same, or the line that was marked as active is
      // the first one of the block.
      selection,
      effects: pressed.of(false),
      userEvent: 'select.pointer',
    })
    const shift = top() - before
    if (Math.abs(shift) > view.defaultLineHeight) view.scrollDOM.scrollTop += shift
    if (rendered) view.dispatch({ scrollIntoView: true })
  }

  /** What the mouse has selected, with the marks that belong to it. */
  private selected() {
    const { doc, selection } = this.view.state
    const { empty, from, to, anchor, head } = selection.main
    if (empty) {
      // A formula counts as one character in a drag. A click goes inside.
      const { pos, inside } = this.start ?? {}
      return head === pos && inside !== undefined
        ? selection.replaceRange(EditorSelection.cursor(inside))
        : selection
    }
    const covers = (line: Line) => !this.shows(line.from, from) && !this.shows(to, line.to)
    const first = doc.lineAt(from)
    const last = doc.lineAt(to)
    // Several items of a list need their marks. The words of one do not.
    const mark = first.number === last.number ? lineMark.exec(first.text)![0].length : 0
    let start = covers(first) ? Math.min(from, first.from + mark) : from
    let end = covers(last) ? Math.max(to, last.to) : to
    if (onRendered(this.view.state)) {
      const source = doc.sliceString(first.from, last.to)
      const marked = withMarks(source, { from: start - first.from, to: end - first.from })
      start = first.from + marked.from
      end = first.from + marked.to
    }
    return selection.replaceRange(
      anchor < head ? EditorSelection.range(start, end) : EditorSelection.range(end, start),
    )
  }

  /** Whether any text is on the page between two places. */
  private shows(from: number, to: number) {
    if (from >= to) return false
    const block = this.blocks.find((block) => block.from <= from && block.to >= to)
    return !block || showsText(block.text, from - block.from, to - block.from)
  }

  update({ state, startState, view }: ViewUpdate) {
    const now = state.field(liveBlocks)
    const before = startState.field(liveBlocks)
    if (now.visible !== before.visible) this.blocks = []
    if (now.pressed || before.pressed)
      view.requestMeasure({ key: this, read: () => this.range(), write: mark })
  }

  /** The same on the page. */
  private range() {
    const { state } = this.view
    if (!onRendered(state)) return
    const { from, to } = state.selection.main
    const [start, end] = [from, to].map((pos) => {
      const block = this.blocks.find((block) => block.from < pos && block.to > pos)
      return block ? placeOf(block.text, pos - block.from) : this.view.domAtPos(pos)
    })
    const range = document.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    return range
  }

  destroy() {
    this.press?.abort()
    mark()
  }
}

/** The mouse is selecting text that is still rendered. Otherwise it would be source. */
function onRendered(state: EditorState) {
  const { from, to } = state.selection.main
  let found = false
  state.field(liveBlocks).visible.between(from, to, () => !(found = true))
  return found
}

// CodeMirror only draws selections on source. Older browsers cannot mark the
// rest. They show the selection once the button is up.
function mark(range?: Range) {
  if (range) CSS.highlights?.set(highlight, new Highlight(range))
  else CSS.highlights?.delete(highlight)
}

export const pointer = ViewPlugin.fromClass(Pointer, {
  eventHandlers: {
    pointerdown({ pointerType }) {
      this.touch = pointerType === 'touch'
    },
    mousedown(event) {
      return this.down(event)
    },
    click(event) {
      return this.tap(event)
    },
    // Let text and files drop on rendered text.
    dragover(event) {
      return !!this.placeAt(event)
    },
  },
  provide: () =>
    EditorView.editorAttributes.of((view) =>
      onRendered(view.state) ? { class: 'cm-rendered-selection' } : null,
    ),
})
