import type { EditorView } from '@codemirror/view'
import { partsOf } from '../../editor/blockText'
import { blockAround } from '../../editor/pointer'

export type Box = { left: number; right: number; top: number; bottom: number }

/** The text in a range, without the lines and other boxes around it. */
function textIn(range: Range) {
  const { commonAncestorContainer: root, startContainer, startOffset, endContainer, endOffset } = range
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const parts: Range[] = []
  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if (!(node instanceof Text) || !range.intersectsNode(node)) continue
    const part = document.createRange()
    part.selectNodeContents(node)
    if (node === startContainer) part.setStart(node, startOffset)
    if (node === endContainer) part.setEnd(node, endOffset)
    parts.push(part)
  }
  return parts
}

/** Everything on the page that shows a part of the note, in source or rendered. */
function shown(view: EditorView, from: number, to: number) {
  const { state, viewport } = view
  const parts: (Range | Element)[] = []
  const end = Math.min(to, viewport.to)
  let hidden: Element | undefined
  for (let at = Math.max(from, viewport.from); at < end;) {
    const block = blockAround(view, at)
    const stop = Math.min(end, block?.to ?? state.doc.lineAt(at).to)
    if (block) {
      parts.push(...partsOf(block.text, at - block.from, stop - block.from))
      hidden ??= block.el
    } else {
      const [start, last] = [view.domAtPos(at, 1), view.domAtPos(stop, -1)]
      const range = document.createRange()
      range.setStart(start.node, start.offset)
      range.setEnd(last.node, last.offset)
      parts.push(...textIn(range))
    }
    at = stop + 1
  }
  // Some of the source does not show, such as the address of a link.
  return parts.length || !hidden ? parts : [hidden.firstElementChild ?? hidden]
}

function boxesOf(part: Range | Element): Iterable<DOMRect> {
  // The box of a display equation is as wide as the page.
  const formula = part instanceof Element ? part.querySelectorAll('.katex-base') : []
  return formula.length ? Array.from(formula, (el) => el.getBoundingClientRect()) : part.getClientRects()
}

/** Where a part of the note is on the page, with one box for each line of text. */
export function linesOf(view: EditorView, from: number, to: number) {
  const lines: Box[] = []
  for (const { left, right, top, bottom } of shown(view, from, to).flatMap((part) => [
    ...boxesOf(part),
  ])) {
    if (right - left < 1) continue
    const line = lines.at(-1)
    const common = line ? Math.min(bottom, line.bottom) - Math.max(top, line.top) : 0
    // A formula can be higher than the words beside it.
    if (line && common > Math.min(bottom - top, line.bottom - line.top) / 2) {
      line.left = Math.min(left, line.left)
      line.right = Math.max(right, line.right)
      line.top = Math.min(top, line.top)
      line.bottom = Math.max(bottom, line.bottom)
    } else lines.push({ left, right, top, bottom })
  }
  return lines
}
