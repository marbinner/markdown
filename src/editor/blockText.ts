import { labelOf } from '../render/equations'
import { align, withMarks, type Span } from './align'

// Where the text of a rendered block is on the page and in its Markdown.

/** A stretch of text, or a formula or an image that counts as one. */
type Piece = { node: Text | Element; at: number; length: number }
export type BlockText = {
  pieces: Piece[]
  spans: Span[]
  source: string
  /** A formula or an image that is all there is, such as a display equation. */
  only?: Piece
}

const image = 'img, .image-placeholder'
const whole = `.katex, .equation-link, ${image}`
// A player has words of its own, which the note does not have.
const generated = '.section-number, .equation-number, .voice-player'

/** Only separates two words or two blocks. */
const isBlank = ({ node }: Piece) => node instanceof Text && !node.data.trim()

/** What a formula, an image or a reference looks like in the source. */
function written(el: Element) {
  if (el instanceof HTMLImageElement) return el.matches('.diagram') ? '' : '![' + el.alt
  if (el.matches(image)) return el.textContent.replace(/^\[Image: (.*)\]$/, '![$1')
  if (el.matches('.katex')) return el.querySelector('annotation')?.textContent ?? ''
  const [, open, label] = /^(\(?)(.*?)\??\)?$/.exec(el.textContent)!
  const name = labelOf((el as HTMLElement).dataset.href?.slice(1) ?? '') ?? label
  return `\\${open && 'eq'}ref{${name}}`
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
  // A block without any text, such as a rule, is one piece itself.
  if (!pieces.length) add(block, '')
  const [first, second] = pieces.filter((piece) => !isBlank(piece))
  const only = second || first?.node instanceof Text ? undefined : first
  return { pieces, spans: align(text, source), source, only }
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
function extent({ spans, source, only }: BlockText, piece: Piece): Span {
  if (piece === only) return { from: 0, to: source.length }
  const { node, at, length } = piece
  const from = spans[at]?.from ?? 0
  const to = spans[at + length - 1]?.to ?? from
  const isImage = (node as Element).matches(image)
  // An equation in a quote has its marks on other lines.
  const before = isImage
    ? null
    : /(?:\$\$?|\\[([])[\s>]*$/.exec(source.slice(Math.max(0, from - 99), from))
  const after = isImage ? /^[^\]]*\]\([^)]*\)/ : /^[\s>]*(?:\$\$?|\\[)\]])/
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
  const { pieces, spans, source, only } = text
  const caret = caretAt(x, y)
  const target = document.elementFromPoint(x, y)
  const hit =
    only ?? pieces.find(({ node }) => node.contains(target) || (caret && node.contains(caret.node)))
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
  const next =
    caret &&
    pieces.find((piece) => piece.length && !isBlank(piece) && range.comparePoint(piece.node, 0) >= 0)
  if (!next) return { at: source.length }
  return { at: next.node instanceof Text ? spans[next.at].from : extent(text, next).from }
}

/** The source of the text between two places on the page. */
export function sourceOf(text: BlockText, range: Range): Span {
  const { pieces, spans, source } = text
  const { startContainer, startOffset, endContainer, endOffset } = range
  const inside = pieces.filter(({ node, length }) => length && range.intersectsNode(node))
  const [first, last] = [inside[0], inside.at(-1)]
  if (!first || !last) return { from: 0, to: 0 }
  const start = first.at + (first.node === startContainer ? startOffset : 0)
  const end = last.at + (last.node === endContainer ? endOffset : last.length)
  return withMarks(source, {
    from: first.node instanceof Text ? (spans[start]?.from ?? source.length) : extent(text, first).from,
    to: last.node instanceof Text ? (spans[end - 1]?.to ?? 0) : extent(text, last).to,
  })
}

/** What shows the source between two offsets. A formula or an image is always whole. */
export function partsOf({ pieces, spans }: BlockText, from: number, to: number) {
  const shows = ({ from: start, to: end }: Span) => start < to && end > from
  return pieces.flatMap((piece) => {
    const { node, at, length } = piece
    const inside = spans.slice(at, at + length)
    const first = inside.findIndex(shows)
    if (first < 0 || isBlank(piece)) return []
    if (node instanceof Element) return node
    const range = document.createRange()
    range.setStart(node, first)
    range.setEnd(node, inside.findLastIndex(shows) + 1)
    return range
  })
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
