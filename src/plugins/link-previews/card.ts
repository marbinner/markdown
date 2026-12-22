import type { EditorView, ViewUpdate } from '@codemirror/view'
import type { PluginEditor } from '../../core/pluginEditor'
import { inCode } from '../../editor/math'
import { linkAt, resolveLink, type Target } from '../../notebook/links'
import { noteTitle } from '../../notebook/notebook'
import { partOf, type Part } from './target'

type Point = { x: number; y: number }
type Hit = { target: Target; area: DOMRect }
/** A card and the link it belongs to. The card is missing while it is drawn. */
type Shown = { area: DOMRect; pinned: boolean; card?: HTMLElement }

// How long the mouse has to rest on a link, and how long it may take to get to
// the card.
const rest = 300
const grace = 200
const margin = 8

const covers = ({ left, right, top, bottom }: DOMRect, { x, y }: Point) =>
  x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1

const contains = (el: Element | undefined, node: EventTarget | null) =>
  !!el && node instanceof Node && el.contains(node)

/** The link under the mouse, in rendered text or in the source, with its place on the page. */
function linkUnder(view: EditorView, editor: PluginEditor, el: Element, point: Point): Hit | undefined {
  const { path } = editor.position()
  function hit(target: Target | undefined, places: Iterable<DOMRect>) {
    // A link can go on in the next line.
    const area = [...places].find((place) => covers(place, point))
    return target && area && { target, area }
  }
  const link = el.closest<HTMLElement>('.live-block a[data-href]')
  if (link) return hit(resolveLink(path, link.dataset.href!), link.getClientRects())
  const offset = el.closest('.cm-line') && view.posAtCoords(point)
  if (offset === null) return
  // A line is enough, since reading a long note takes a moment.
  const { from, text } = view.state.doc.lineAt(offset)
  const found = linkAt({ path, text }, offset - from)
  if (!found || inCode(view.state, from + found.from)) return
  const start = view.domAtPos(from + found.from, 1)
  const end = view.domAtPos(from + found.to, -1)
  const range = document.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  return hit(found.target, range.getClientRects())
}

/** Shows what a link leads to in a card next to it. */
export function linkCard(view: EditorView, editor: PluginEditor) {
  let shown: Shown | undefined
  let resting = 0
  let leaving = 0

  function close() {
    clearTimeout(resting)
    hide()
  }
  /** The mouse may already rest on another link. */
  function hide() {
    clearTimeout(leaving)
    leaving = 0
    const card = shown?.card
    shown = undefined
    if (contains(card, document.activeElement)) view.focus()
    card?.remove()
  }

  function build({ path, lines }: Part, html: string) {
    const card = document.createElement('section')
    card.className = 'link-preview'
    card.setAttribute('aria-label', 'Preview of ' + noteTitle(path))
    const name = document.createElement('button')
    name.type = 'button'
    name.textContent = noteTitle(path)
    name.title = 'Open ' + path
    name.onclick = () => {
      close()
      editor.open(path, lines.line + 1)
    }
    const body = document.createElement('div')
    body.className = 'live-block'
    body.tabIndex = -1
    body.innerHTML = html
    for (const part of body.querySelectorAll('.live-only')) part.remove()
    for (const el of body.querySelectorAll('[id]')) el.removeAttribute('id')
    for (const link of body.querySelectorAll('a')) link.removeAttribute('href')
    if (!body.textContent!.trim() && !body.querySelector('img')) {
      body.textContent = 'Nothing written yet'
      body.classList.add('empty')
    }
    card.append(name, body)
    card.addEventListener('focusout', ({ relatedTarget }) => {
      if (!contains(card, relatedTarget)) close()
    })
    card.onkeydown = (event) => {
      // Like the arrow keys.
      if (event.key === 'j') body.scrollBy(0, 40)
      if (event.key === 'k') body.scrollBy(0, -40)
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    return card
  }

  // Below the link if the card fits there, or else on the side with more room.
  function place(card: HTMLElement, { left, top, bottom }: DOMRect) {
    const page = view.scrollDOM.getBoundingClientRect()
    const above = top - page.top - 2 * margin
    const below = page.bottom - bottom - 2 * margin
    const { width, height } = card.getBoundingClientRect()
    const under = height <= below || below >= above
    card.style.maxHeight = Math.max(under ? below : above, 0) + 'px'
    const right = document.documentElement.clientWidth - width - margin
    card.style.left = Math.max(margin, Math.min(left - margin, right)) + 'px'
    if (under) card.style.top = bottom + margin / 2 + 'px'
    else card.style.bottom = window.innerHeight - top + margin / 2 + 'px'
  }

  async function open(part: Part, area: DOMRect, pinned = false) {
    close()
    const mine: Shown = { area, pinned }
    shown = mine
    const html = await editor.draw(part, part.lines)
    // The mouse has moved on in the meantime, or another card is open.
    if (shown !== mine) return
    mine.card = build(part, html)
    document.body.append(mine.card)
    place(mine.card, area)
  }

  function hover(el: Element, point: Point) {
    const hit = linkUnder(view, editor, el, point)
    const part = hit && partOf(editor, hit.target)
    if (part && typeof part !== 'string') void open(part, hit.area)
  }

  /** The mouse is no longer on the link or its card. It may come right back. */
  function leave() {
    clearTimeout(resting)
    // After a click it stays, so that its text can be selected and copied.
    if (!shown || shown.pinned || contains(shown.card, document.activeElement)) return
    leaving ||= window.setTimeout(hide, shown.card ? grace : 0)
  }
  function move(event: PointerEvent) {
    clearTimeout(resting)
    if (event.pointerType === 'touch') return
    const { target: el, buttons } = event
    if (shown && (covers(shown.area, event) || contains(shown.card, el))) {
      clearTimeout(leaving)
      leaving = 0
      return
    }
    leave()
    if (buttons || !(el instanceof Element) || !view.contentDOM.contains(el)) return
    resting = window.setTimeout(() => hover(el, event), rest)
  }
  function press({ target }: Event) {
    clearTimeout(resting)
    if (!contains(shown?.card, target)) close()
  }
  const stop = new AbortController()
  const { signal } = stop
  document.addEventListener('pointermove', move, { signal, passive: true })
  document.documentElement.addEventListener('pointerleave', leave, { signal })
  document.addEventListener('pointerdown', press, { signal, capture: true })
  window.addEventListener('resize', close, { signal })
  view.scrollDOM.addEventListener('scroll', close, { signal, passive: true })

  return {
    close() {
      const open = !!shown?.card
      close()
      return open
    },
    /** Show the link at the cursor. The second time, go into its card. */
    show() {
      if (shown?.pinned && shown.card)
        return shown.card.querySelector<HTMLElement>('.live-block')!.focus()
      const { path, offset } = editor.position()
      const link = linkAt({ path, text: editor.text() }, offset)
      if (!link) return editor.notify('Place the cursor on a link')
      const part = partOf(editor, link.target)
      if (typeof part === 'string') return editor.notify(part)
      const { from } = view.state.doc.lineAt(offset)
      const start = view.coordsAtPos(Math.max(from, link.from), 1)
      const end = view.coordsAtPos(offset, 1)
      if (!start || !end) return
      const area = new DOMRect(start.left, end.top, 0, end.bottom - end.top)
      void open(part, area, true)
    },
    update({ docChanged, selectionSet, focusChanged }: ViewUpdate) {
      const left = focusChanged && !view.hasFocus && !contains(shown?.card, document.activeElement)
      if (docChanged || selectionSet || left) close()
    },
    destroy() {
      stop.abort()
      close()
    },
  }
}
