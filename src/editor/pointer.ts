import { EditorSelection, EditorState, Transaction, type Line } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { withMarks } from './align'
import { blockText, offsetAt, placeOf, showsText, sourceOf, type BlockText } from './blockText'
import { liveBlocks, pressed } from './live'

export type Point = { x: number; y: number }
export type Place = { pos: number; assoc: -1 | 1; inside?: number }
type RenderedBlock = { from: number; to: number; el: Element; text: BlockText }

/** The rendered block that contains a part of the note. */
export function blockAround(view: EditorView, from: number, to = from) {
  let found: RenderedBlock | undefined
  view.state.field(liveBlocks).visible.between(from, to, (start, end) => {
    const { node, offset } = view.domAtPos(start)
    const el = node.childNodes[offset]
    if (start <= from && end >= to && el instanceof Element)
      found = { from: start, to: end, el, text: blockText(el, view.state.sliceDoc(start, end)) }
  })
  return found
}

/** The selection of a long press that starts in rendered text. CodeMirror does not know it. */
export function longPress({ selection }: EditorState) {
  const native = getSelection()
  const node = native?.anchorNode
  if (!node || native.isCollapsed || !selection.main.empty) return
  const el = node instanceof Element ? node : node.parentElement
  return el?.closest('.rendered-block') ? native : undefined
}

// CodeMirror can take it for a move of the cursor.
const keepLongPress = EditorState.transactionFilter.of((tr) => {
  const read = tr.annotation(Transaction.userEvent) === 'select' && !tr.scrollIntoView
  return read && longPress(tr.startState) ? [] : tr
})

const highlight = 'rendered-selection'
const lineMark = /^(?:[\s>]|(?:[-*+]|\d+[.)]|#+) )*/

// Let the mouse work on rendered text as it does on its source. CodeMirror
// follows the clicks and drags itself, once it knows which place in the note is
// under the pointer. The blocks only turn into source when the button is up, so
// that nothing moves on the way.
class Pointer {
  private readonly view: EditorView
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
    return el && this.view.contentDOM.contains(el)
      ? blockAround(this.view, this.view.posAtDOM(el))
      : undefined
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
    const up = (event: MouseEvent) => this.up(event)
    window.addEventListener('mouseup', up, { signal })
    window.addEventListener('dragend', up, { signal })
    window.addEventListener('mousemove', (event) => event.buttons || up(event), { signal })
    view.dispatch({ effects: pressed.of(true) })
    return false
  }

  tap(event: MouseEvent) {
    const { view } = this
    const place = this.touch && this.placeAt(event)
    if (!place || view.state.readOnly) return !!place
    const { pos, inside: head = pos } = place
    const anchor = event.shiftKey ? view.state.selection.main.anchor : head
    view.dispatch({ selection: { anchor, head }, effects: pressed.of(true) })
    this.settle(view.state.selection, pos)
    view.focus()
    return true
  }

  /** A long press on rendered text selects it without CodeMirror. Copy its source. */
  copy({ clipboardData }: ClipboardEvent) {
    const { view } = this
    const { contentDOM } = view
    const { doc, selection } = view.state
    const native = getSelection()
    if (!selection.main.empty || !native?.rangeCount || native.isCollapsed) return false
    const range = native.getRangeAt(0)
    const places = [...contentDOM.querySelectorAll('.rendered-block')].flatMap((el) => {
      const block = range.intersectsNode(el) && blockAround(view, view.posAtDOM(el))
      if (!block) return []
      const { from, to } = sourceOf(block.text, range)
      return [block.from + from, block.from + to]
    })
    if (!places.length) return false
    // It can go on into the text that someone edits.
    for (const [node, offset] of [
      [range.startContainer, range.startOffset],
      [range.endContainer, range.endOffset],
    ] as const)
      if (contentDOM.contains(node) && !node.parentElement?.closest('.rendered-block'))
        places.push(view.posAtDOM(node, offset))
    clipboardData?.setData('text/plain', doc.sliceString(Math.min(...places), Math.max(...places)))
    return true
  }

  private up({ x, y, detail }: MouseEvent) {
    const { view } = this
    this.press?.abort()
    const pos = view.posAtCoords({ x, y }, false)
    this.repeated = false
    this.settle(this.selected(), pos)
    if (detail === 1) this.click = { x, y, pos: view.state.selection.main.head }
  }

  /** Select, and let the page follow. The place under the pointer stays there. */
  private settle(selection: EditorSelection, pos: number) {
    const { view } = this
    const top = () => view.coordsAtPos(pos)?.top ?? 0
    const before = top()
    view.dispatch({
      // Also when it is the same. The active line was that of the whole block until now.
      selection,
      effects: pressed.of(false),
      userEvent: 'select.pointer',
    })
    // Leave small steps alone. They are less disturbing than a page that moves.
    const shift = top() - before
    if (Math.abs(shift) > view.defaultLineHeight) view.scrollDOM.scrollTop += shift
    view.dispatch({ effects: EditorView.scrollIntoView(pos) })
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
    const block = blockAround(this.view, from, to)
    return !block || showsText(block.text, from - block.from, to - block.from)
  }

  update({ state, startState, view, transactions }: ViewUpdate) {
    const now = state.field(liveBlocks)
    const before = startState.field(liveBlocks)
    if (now.pressed || before.pressed || now.whole || before.whole)
      view.requestMeasure({ key: this, read: () => this.range(), write: mark })
    if (now.whole && transactions.some((tr) => tr.isUserEvent('select.search')))
      view.requestMeasure({ read: () => this.range(), write: (range) => range && this.show(range) })
  }

  /** CodeMirror only knows how to show a whole block, which can be long. */
  private show(range: Range) {
    const { scrollDOM } = this.view
    const { top, bottom } = scrollDOM.getBoundingClientRect()
    const found = range.getBoundingClientRect()
    if (found.top < top || found.bottom > bottom)
      scrollDOM.scrollTop += found.top - top - (bottom - top) / 3
  }

  /** The same on the page. */
  private range() {
    const { state } = this.view
    const { from, to, empty } = state.selection.main
    if (empty || !onRendered(state)) return
    const [start, end] = [from, to].map((pos) => {
      const block = blockAround(this.view, pos)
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
    copy(event) {
      return this.copy(event)
    },
    // Let text and files drop on rendered text.
    dragover(event) {
      return !!this.placeAt(event)
    },
  },
  provide: () => [
    keepLongPress,
    EditorView.editorAttributes.of((view) =>
      onRendered(view.state) ? { class: 'cm-rendered-selection' } : null,
    ),
  ],
})
