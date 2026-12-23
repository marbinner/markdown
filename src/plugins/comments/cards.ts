import { invertedEffects, isolateHistory, undo } from '@codemirror/commands'
import { Annotation, StateEffect } from '@codemirror/state'
import { EditorView, type ViewUpdate } from '@codemirror/view'
import type { PluginEditor } from '../../core/pluginEditor'
import { finishWord } from '../../editor/composing'
import { liveBlocks } from '../../editor/live'
import { formulaAt } from '../../editor/math'
import { commentAt, endOf, type Comment } from '../../notebook/comments'
import { commentCard, type CommentCard } from './card'
import { linesOf, type Box } from './marks'
import { stack } from './stack'

/** Cards need this much room beside the text. With less, one opens at a time. */
const enough = 200
/** Between a card and the text, and between the last line of a passage and its card. */
const gap = 8
/** Puts the name on a card level with the text. */
const rise = 7

/** The cursor goes to a comment because someone opened it. */
const visit = Annotation.define<boolean>()
/** Someone accepted a comment. An undo brings it back together with the text. */
const accepted = StateEffect.define<{ comment: Comment; gone: boolean }>({
  map: ({ comment, gone }, changes) => ({
    comment: { ...comment, from: changes.mapPos(comment.from) },
    gone,
  }),
})
export const undoAccept = invertedEffects.of(({ effects }) =>
  effects.flatMap((effect) =>
    effect.is(accepted) ? accepted.of({ ...effect.value, gone: !effect.value.gone }) : [],
  ),
)

function element(className: string, parent: Element) {
  const el = document.createElement('div')
  el.className = className
  parent.append(el)
  return el
}

/** Highlights the passages with comments and shows the cards next to them. */
export function commentCards(view: EditorView, editor: PluginEditor, drawn: () => void) {
  const { scrollDOM } = view
  const source = view.dom.closest('#source')!
  const layer = element('comments over-text', scrollDOM)
  layer.role = 'region'
  layer.setAttribute('aria-label', 'Comments')
  const marks = element('comment-marks', layer)
  const cards = new Map<string, CommentCard>()
  let list: Comment[] = []
  /** The card that is open, and the last one while the cursor stays there. */
  let open: string | undefined
  let last: string | undefined
  /** Cards stand beside the text. */
  let beside = false
  /** Bring this card into view as soon as it has its text, and maybe the keyboard to it. */
  let reveal: string | undefined
  let focusing = false
  /** Someone chose this card, so it stays open when chat takes the room beside the text. */
  let chosen: string | undefined

  const path = () => editor.position().path
  const find = (id?: string) => list.find((comment) => comment.id === id)
  const measure = () => view.requestMeasure({ key: layer, read, write })
  const sizes = new ResizeObserver((entries) => {
    // An on-screen keyboard can cover the card that made it open.
    if (entries.some(({ target }) => target === scrollDOM)) reveal = open
    measure()
  })
  // The room beside the text is its padding.
  sizes.observe(scrollDOM, { box: 'border-box' })

  /** Keep a margin free for the cards, unless long lines go on to the right of the page. */
  function makeRoom() {
    source.classList.toggle('commented', !!list.length && view.lineWrapping)
  }
  function read() {
    const page = scrollDOM.getBoundingClientRect()
    const text = view.contentDOM.getBoundingClientRect()
    const x = text.left
    const y = page.top - scrollDOM.scrollTop
    const { viewport, documentTop } = view
    return {
      left: x - page.left + scrollDOM.scrollLeft,
      width: text.width,
      room: parseFloat(getComputedStyle(scrollDOM).paddingRight),
      rows: list.map((comment) => {
        const near = comment.from < viewport.to && endOf(comment) > viewport.from
        const lines = near ? linesOf(view, comment.from, endOf(comment)) : []
        // Farther away, an estimate has to do.
        const at = documentTop + view.lineBlockAt(comment.from).top
        const { top, bottom, left } = lines[0] ?? { top: at, bottom: at, left: x }
        return {
          comment,
          lines: lines.map((box) => shift(box, x, y)),
          left: left - x,
          top: top - y - rise,
          bottom: (lines.at(-1)?.bottom ?? bottom) - y,
          height: cards.get(comment.id)?.el.offsetHeight ?? 0,
        }
      }),
    }
  }
  const shift = ({ left, right, top, bottom }: Box, x: number, y: number): Box => ({
    left: left - x,
    right: right - x,
    top: top - y,
    bottom: bottom - y,
  })

  function write({ left, width, room, rows }: ReturnType<typeof read>) {
    // The editor only knows by now whether lines wrap.
    makeRoom()
    if (beside && room < enough && open !== chosen) open = undefined
    beside = room >= enough
    editor.comments.face(open)
    layer.classList.toggle('beside', beside)
    layer.style.left = left + 'px'
    layer.style.width = width + 'px'
    layer.style.setProperty('--room', room + 'px')
    marks.replaceChildren(
      ...rows.flatMap(({ comment, lines }) => lines.map((box) => mark(comment, box))),
    )
    const active = rows.findIndex(({ comment }) => comment.id === open)
    const tops = beside ? stack(rows, active, gap) : rows.map(({ bottom }) => bottom + gap)
    for (const [i, { comment, left }] of rows.entries()) {
      const card = cards.get(comment.id)
      if (!card) continue
      const { style, classList, offsetWidth } = card.el
      classList.toggle('open', i === active)
      style.top = tops[i] + 'px'
      style.left = beside ? '' : Math.max(gap, Math.min(left, width - offsetWidth - gap)) + 'px'
    }
    // Leave some room below the lowest card, also for the sign in the reading view.
    const lowest = beside ? rows.length - 1 : active
    const below = view.state.readOnly ? 60 : gap
    layer.style.height = (rows[lowest] ? tops[lowest] + rows[lowest].height + below : 0) + 'px'
    const shown = open && cards.get(open)?.el
    if (!shown || !shown.classList.contains('drawn')) return
    // The browser would scroll to where the card was before.
    if (focusing) shown.focus({ preventScroll: true })
    focusing = false
    if (open === reveal) show(shown)
  }
  function mark({ id, kind }: Comment, { left, right, top, bottom }: Box) {
    const el = document.createElement('i')
    el.dataset.kind = kind
    el.dataset.comment = id
    el.classList.toggle('open', id === open)
    Object.assign(el.style, {
      left: left + 'px',
      top: top + 'px',
      width: right - left + 'px',
      height: bottom - top + 'px',
    })
    return el
  }
  /** Scroll until all of a card shows, as far as its passage stays in view. */
  function show(card: HTMLElement) {
    reveal = undefined
    const page = scrollDOM.getBoundingClientRect()
    const { top, bottom, left, right } = card.getBoundingClientRect()
    const above = beside ? 0 : 3 * view.defaultLineHeight
    const below = Math.min(bottom + gap - page.bottom, top - above - page.top)
    if (below > 0) scrollDOM.scrollTop += below
    // Lines that do not wrap can be wider than the page.
    const aside = Math.min(right + gap - page.right, left - gap - page.left)
    if (aside > 0) scrollDOM.scrollLeft += aside
  }

  function draw(arriving = false) {
    list = editor.settings.comments ? editor.comments.of(path()) : []
    let focused: string | undefined
    for (const [id, { el, shows }] of cards) {
      const comment = find(id)
      if (comment && shows(comment)) continue
      if (el.contains(document.activeElement)) focused = id
      sizes.unobserve(el)
      el.remove()
      cards.delete(id)
    }
    if (!find(open)) open = undefined
    // Tab goes through the cards in the order of the text.
    let previous: Element = marks
    for (const [i, comment] of list.entries()) {
      let card = cards.get(comment.id)
      if (!card) {
        cards.set(comment.id, (card = build(comment)))
        card.el.classList.toggle('arriving', arriving)
        previous.after(card.el)
        sizes.observe(card.el)
      }
      card.update(comment, i, list.length)
      previous = card.el
    }
    makeRoom()
    layer.hidden = !list.length
    // The keyboard goes on to the new version of the card, and the page stays where it is.
    if (find(focused)) {
      open = focused
      focusing = true
    } else if (focused) toText()
    drawn()
    measure()
  }
  function build(comment: Comment) {
    const { id, from } = comment
    const inside = formulaAt(view.state, from)
    const formula = !!inside && inside.start <= from && inside.end >= endOf(comment)
    const card = commentCard(editor, comment, formula, {
      accept: (mouse) => accept(id, mouse),
      dismiss: (mouse) => dismiss(id, mouse),
      reply: () => reply(id),
      close,
      undo() {
        undo(view)
        view.focus()
      },
      step: (direction) => step(direction, id),
      leave,
    })
    card.el.onclick = (event) => {
      if (event.target instanceof Element && event.target.closest('button, a')) return
      if (id !== open && getSelection()?.isCollapsed) activate(id)
    }
    card.el.onmouseenter = () => point(id, true)
    card.el.onmouseleave = () => point(id, false)
    return card
  }
  /** Show all of a card that a click has opened, once the page is where the click leaves it. */
  function revealOpen() {
    reveal = open
    readFirst()
    measure()
  }
  /** Tells which passage a card belongs to while the mouse is on it. */
  function point(id: string, on: boolean) {
    for (const el of marks.querySelectorAll(`[data-comment="${id}"]`)) el.classList.toggle('near', on)
  }

  function activate(id?: string, focus = false) {
    last = undefined
    open = chosen = reveal = id
    focusing = focus
    measure()
  }
  const focused = () => layer.contains(document.activeElement)
  /** Whoever has touched a card reads on, and an on-screen keyboard would be in the way. */
  function toText() {
    if (finger && !beside) (document.activeElement as HTMLElement | null)?.blur()
    else view.focus()
  }
  /** Go to a comment and open it. The keyboard stays in the note or on the cards. */
  function go({ id, from }: Comment, focus = focused()) {
    view.dispatch({
      selection: { anchor: from },
      effects: EditorView.scrollIntoView(from, { yMargin: 80 }),
      annotations: visit.of(true),
    })
    activate(id, focus)
  }
  function close() {
    const was = open
    open = undefined
    last = was
    if (focused()) toText()
    measure()
    return !!was
  }
  function leave() {
    if (beside) view.focus()
    else close()
  }

  const at = (offset: number) => commentAt(list, offset)
  const current = () => find(open) ?? at(view.state.selection.main.head)

  /** The one after or before an open comment, or else the cursor. */
  function next(direction: 1 | -1, id = open ?? last) {
    const index = list.findIndex((comment) => comment.id === id)
    if (index >= 0) return list[index + direction]
    const { head } = view.state.selection.main
    if (direction > 0) return list.find(({ from }) => from >= head)
    return list.findLast(({ from }) => from < head)
  }
  function step(direction: 1 | -1, id?: string, focus = focused()) {
    reappear()
    const comment = next(direction, id)
    if (comment) go(comment, focus)
    else if (!list.length) editor.notify('This note has no comments')
    else editor.notify(direction > 0 ? 'There are no comments below' : 'There are no comments above')
  }
  /** Whoever goes to a comment wants to see it. */
  function reappear() {
    if (!editor.settings.comments) editor.saveSettings({ comments: true })
  }
  /** Talk to the agent about a comment. It knows which one is open. */
  function reply(id = current()?.id) {
    const comment = find(id)
    if (!comment) return editor.notify('Place the cursor on a comment')
    go(comment, false)
    editor.run('agent')
  }
  /**
   * Take a comment away. A key on its card goes on to another one. After a
   * click, people write on.
   */
  function finish({ id }: Comment, mouse: boolean, change: () => void) {
    const here = !!cards.get(id)?.el.contains(document.activeElement)
    const { id: other } = next(1, id) ?? next(-1, id) ?? {}
    change()
    const comment = find(other)
    if (here && comment && !mouse) go(comment, true)
    else if (here) toText()
  }

  function accept(id = current()?.id, mouse = false) {
    if (view.state.readOnly) return editor.notify('Go back to editing to change this note.')
    finishWord(view)
    const comment = find(id)
    if (!comment) return editor.notify('Place the cursor on a comment')
    const { replacement, from, passage, quote } = comment
    if (replacement === undefined) return editor.notify('This comment suggests no change')
    if (passage !== quote) return editor.notify('This passage has changed since')
    finish(comment, mouse, () => {
      const changes = view.state.changes({ from, to: endOf(comment), insert: replacement })
      view.dispatch({
        changes,
        selection: view.state.selection.map(changes, 1),
        effects: accepted.of({ comment, gone: true }),
        annotations: isolateHistory.of('full'),
      })
    })
  }
  function dismiss(id = current()?.id, mouse = false) {
    const comment = find(id)
    if (!comment) return editor.notify('Place the cursor on a comment')
    finish(comment, mouse, () => clear([comment]))
  }
  function clear(comments: Comment[]) {
    if (!comments.length) return editor.notify('This note has no comments')
    const note = path()
    void editor.comments.dismiss(...comments.map(({ id }) => id))
    const text = comments.length === 1 ? 'Comment dismissed' : `${comments.length} comments dismissed`
    editor.notify(text, { label: 'Undo', run: () => editor.comments.add(note, ...comments) })
  }

  // A finger on the source, and any click in a note that is read-only, only
  // reaches the page.
  let finger = false
  /** The comment that the last tap in the text has opened, and the one before that. */
  let tapped: string | undefined
  let before: string | undefined
  function press({ pointerType }: PointerEvent) {
    finger = pointerType === 'touch'
    before = tapped
  }
  /** The keyboard would cover a comment. It comes when someone taps the same passage again. */
  function readFirst() {
    tapped = open
    if (finger && !beside && open && open !== before) view.contentDOM.blur()
  }
  function click(event: MouseEvent) {
    openAt(event)
    readFirst()
  }
  function openAt({ target, clientX: x, clientY: y }: MouseEvent) {
    if (!(target instanceof Element) || !view.contentDOM.contains(target)) return
    const { readOnly, selection } = view.state
    if (!readOnly && (!finger || target.closest('.rendered-block'))) return
    if (!selection.main.empty || !getSelection()?.isCollapsed || target.closest('a')) return
    const offset = view.posAtCoords({ x, y })
    activate(offset === null ? undefined : at(offset)?.id)
  }
  view.dom.addEventListener('pointerdown', press)
  view.dom.addEventListener('click', click)
  // Formulas change their size with their fonts, and the editor does not notice.
  document.fonts.addEventListener('loadingdone', measure)

  function opened() {
    editor.comments.settle(path())
    open = last = undefined
    draw()
  }
  // Another note gets new cards, and someone may have opened one of them already.
  queueMicrotask(() => layer.isConnected && !open && opened())

  /** Open the comment under the cursor, unless someone selects text or writes. */
  function followCursor({ state, transactions }: ViewUpdate) {
    const { main } = state.selection
    last = undefined
    // Reading moves the cursor with the page. Clicks have a listener of their own.
    if (state.readOnly || transactions.some((tr) => tr.annotation(visit))) return
    const here = main.empty ? at(main.head)?.id : undefined
    const clicked = transactions.some((tr) => tr.isUserEvent('select.pointer'))
    if (state.field(liveBlocks).pressed) return
    if (beside || clicked || here !== open) open = beside || clicked ? here : undefined
    if (clicked) queueMicrotask(revealOpen)
  }

  return {
    opened,
    /** The comments on a note have changed, or someone wants to see one of them. */
    draw(note: string, id?: string) {
      if (note !== path()) return
      if (id) reappear()
      draw(true)
      const comment = find(id)
      if (comment) go(comment)
    },
    update(update: ViewUpdate) {
      const { docChanged, changes, state, transactions } = update
      if (docChanged) {
        if (editor.comments.follow(path(), changes, state.doc)) draw()
        if (!beside && transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete')))
          open = undefined
      }
      for (const effect of transactions.flatMap(({ effects }) => effects)) {
        if (!effect.is(accepted)) continue
        const { comment, gone } = effect.value
        const note = path()
        // The notebook gets the new text right after this.
        queueMicrotask(() =>
          gone ? editor.comments.remove(comment.id) : editor.comments.add(note, comment),
        )
      }
      if (!list.length) return
      if (update.selectionSet || (docChanged && beside)) followCursor(update)
      measure()
    },
    close,
    /** Whether a card covers a part of the text. */
    covers: () => !beside && !!open,
    /** Open the comment at the cursor, or else the nearest one below or above, and go to its card. */
    show() {
      reappear()
      const comment = current() ?? next(1) ?? next(-1)
      if (comment) go(comment, true)
      else editor.notify('This note has no comments')
    },
    step,
    accept: () => accept(),
    dismiss: () => dismiss(),
    clear: () => clear(editor.comments.of(path())),
    reply: () => reply(),
    /** The comments of this note show, or no longer do. */
    toggled: () => draw(),
    destroy() {
      view.dom.removeEventListener('pointerdown', press)
      view.dom.removeEventListener('click', click)
      document.fonts.removeEventListener('loadingdone', measure)
      sizes.disconnect()
      editor.comments.face()
      source.classList.remove('commented')
      layer.remove()
    },
  }
}
