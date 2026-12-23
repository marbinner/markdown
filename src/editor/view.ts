import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, type EditorViewConfig } from '@codemirror/view'
import { liveBlocks } from './live'
import { longPress, pointer, type Place, type Point } from './pointer'

// Chrome on Android writes into a copy of the text around the cursor.
type Observer = { editContext?: { reset(state: EditorState): void } | null }
type DocView = { updateSelection(mustRead?: boolean, fromPointer?: boolean): void }

// CodeMirror normally skips block widgets on vertical moves. A live block
// represents editable lines, including the intermediate steps of counted Vim
// motions. Bound each visual step to at most one underlying source line.
export class MarkdownView extends EditorView {
  constructor(config: EditorViewConfig) {
    super(config)
    this.keepLongPress()
  }
  // CodeMirror 6.44 forgets that copy here. What people write in the next note
  // would then change the wrong words, or get lost.
  override setState(state: EditorState) {
    super.setState(state)
    const { observer } = this as unknown as { observer: Observer }
    observer.editContext?.reset(state)
    this.keepLongPress()
  }
  // CodeMirror puts its cursor back on the page after each update, also after
  // one in the background. That would end the selection of a long press.
  private keepLongPress() {
    const { docView } = this as unknown as { docView: DocView }
    const { updateSelection } = docView
    docView.updateSelection = (...args) => {
      if (!longPress(this.state)) updateSelection.apply(docView, args)
    }
  }
  // CodeMirror can take that selection for a move of the cursor. What it reads
  // from the page comes like this, and commands come with a transaction.
  override dispatch(...specs: (Transaction | readonly Transaction[] | TransactionSpec)[]) {
    const [read] = specs as (TransactionSpec | undefined)[]
    if (read?.userEvent === 'select' && !read.scrollIntoView && longPress(this.state)) return
    super.dispatch(...(specs as TransactionSpec[]))
  }
  // Browsers do not type at the cursor as long as something else is selected.
  override focus() {
    longPress(this.state)?.removeAllRanges()
    super.focus()
  }
  override update(transactions: readonly Transaction[]) {
    // The cursor goes elsewhere on purpose, and not only with the page of a reader.
    if (transactions.some((tr) => tr.selection && !tr.isUserEvent('select.follow')))
      longPress(this.state)?.removeAllRanges()
    super.update(transactions)
  }
  // CodeMirror sees a rendered block as one piece. Look inside it.
  override posAndSideAtCoords(coords: Point, precise: false): Place
  override posAndSideAtCoords(coords: Point): Place | null
  override posAndSideAtCoords(coords: Point, precise = true) {
    const place = this.plugin(pointer)?.placeAt(coords, precise)
    return place ?? super.posAndSideAtCoords(coords, precise as false)
  }
  override posAtCoords(coords: Point, precise: false): number
  override posAtCoords(coords: Point): number | null
  override posAtCoords(coords: Point, precise = true) {
    return this.posAndSideAtCoords(coords, precise as false)?.pos ?? null
  }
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
