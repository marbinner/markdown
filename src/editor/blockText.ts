import { labelOf } from '../render/equations'
import { align, type Span } from './align'

// Where the text of a rendered block is on the page and in its Markdown.

/** A stretch of text, or a formula or an image that counts as one. */
type Piece = { node: Text | Element; at: number; length: number }
export type BlockText = { pieces: Piece[]; spans: Span[]; source: string }

const whole = '.katex, img, .equation-link'
const generated = '.section-number, .equation-number'

/** What a formula, an image or a reference looks like in the source. */
function written(el: Element) {
  if (el instanceof HTMLImageElement) return el.matches('.diagram') ? '' : '![' + el.alt
  if (el.matches('.katex')) return el.querySelector('annotation')?.textContent ?? ''
  return labelOf((el as HTMLElement).dataset.href?.slice(1) ?? '') ?? el.textContent
}

function read(block: Element, source: string): BlockText {
  const pieces: Piece[] = []
  let text = ''
  function add(node: Text | Element, content: string) {
    pieces.push({ node, at: text.length, length: content.length })
    text += content
  }
  function visit(node: Node) {
    if (node instanceof Text) return add(node, node.data)
    if (!(node instanceof Element) || node.matches(generated)) return
    if (node.matches(whole)) return add(node, written(node))
    node.childNodes.forEach(visit)
  }
  visit(block)
  return { pieces, spans: align(text, source), source }
}

// Comparing takes a moment in a long list, and a drag asks again and again.
const texts = new WeakMap<Element, BlockText>()
export function blockText(block: Element, source: string) {
  let text = texts.get(block)
  if (text?.source !== source) texts.set(block, (text = read(block, source)))
  return text
}

/** Whether any text shows between two offsets in the source. */
export const showsText = ({ spans, source }: BlockText, from: number, to: number) =>
  spans.some((span) => span.from < to && span.to > from && source.slice(span.from, span.to).trim())

function caretAt(x: number, y: number) {
  const caret = document.caretPositionFromPoint?.(x, y)
  if (caret) return { node: caret.offsetNode, offset: caret.offset }
  // Safari has only this one.
  const range = document.caretRangeFromPoint?.(x, y)
  return range && { node: range.startContainer, offset: range.startOffset }
}

/** The source of a formula, an image or a reference with the marks around it. */
function extent({ pieces, spans, source }: BlockText, { node, at, length }: Piece): Span {
  if (pieces.every((piece) => piece.node === node || !piece.node.textContent?.trim()))
    return { from: 0, to: source.length }
  const from = spans[at]?.from ?? 0
  const to = spans[at + length - 1]?.to ?? from
  const before = /(?:\$\$?|\\[([]|\\(?:eq)?ref *\{)\s*$/.exec(source.slice(Math.max(0, from - 99), from))
  const after = node instanceof HTMLImageElement ? /^[^\]]*\]\([^)]*\)/ : /^\s*(?:\$\$?|\\[)\]]|\})/
  return {
    from: from - (before?.[0].length ?? 0),
    to: to + (after.exec(source.slice(to))?.[0].length ?? 0),
  }
}

/**
 * The offset in the source for a place on the page. A formula or an image counts
 * as one character, and `inside` is where to edit it.
 */
export function offsetAt(text: BlockText, x: number, y: number): { at: number; inside?: number } {
  const { pieces, spans, source } = text
  const caret = caretAt(x, y)
  const target = document.elementFromPoint(x, y)
  const hit = pieces.find(({ node }) => node.contains(target) || (caret && node.contains(caret.node)))
  if (hit?.node instanceof Element) {
    const { from, to } = extent(text, hit)
    // A long formula can continue on the next line.
    const { left, top, width } = [...hit.node.getClientRects()].at(-1)!
    return { at: y < top || x < left + width / 2 ? from : to, inside: spans[hit.at]?.from ?? from }
  }
  if (hit && caret) {
    const index = hit.at + caret.offset
    return { at: caret.offset < hit.length ? spans[index].from : spans[index - 1].to }
  }
  // Beside the text, such as in the margin of a list.
  const range = document.createRange()
  if (caret) range.setStart(caret.node, caret.offset)
  const next = caret && pieces.find(({ node, length }) => length && range.comparePoint(node, 0) >= 0)
  return { at: next ? spans[next.at].from : source.length }
}

/** The piece for an offset in the source, and how far in. */
function find({ pieces, spans }: BlockText, offset: number) {
  const next = spans.findIndex(({ to }) => to > offset)
  const index = next < 0 ? spans.length : next
  const piece = pieces.findLast(({ at }) => at <= index)!
  return { ...piece, offset: Math.min(index - piece.at, piece.length) }
}

/** The place in the page for an offset in the source. */
export function placeOf(text: BlockText, at: number) {
  const { node, offset } = find(text, at)
  if (node instanceof Text) return { node, offset }
  const parent = node.parentNode!
  return { node: parent, offset: [...parent.childNodes].indexOf(node) + (offset ? 1 : 0) }
}

/** Where to draw the cursor for an offset inside a block. */
export function caretRect(block: Element, at: number) {
  const text = texts.get(block)
  if (!text) return null
  const { node, offset, length } = find(text, at)
  const after = offset > 0 && (offset === length || node instanceof Element)
  // A place has no size of its own. Measure the character next to it.
  const range = document.createRange()
  if (node instanceof Element) range.selectNode(node)
  else {
    range.setStart(node, after ? offset - 1 : offset)
    range.setEnd(node, after ? offset : offset + 1)
  }
  const { left, right, top, bottom } = range.getBoundingClientRect()
  const x = after ? right : left
  return { left: x, right: x, top, bottom }
}
