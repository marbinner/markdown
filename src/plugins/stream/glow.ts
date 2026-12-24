import { StateEffect, StateField, type Extension, type Transaction } from '@codemirror/state'
import { layer, RectangleMarker, ViewPlugin, type EditorView } from '@codemirror/view'
import { linesOf } from '../comments/marks'

// What the agent has just put into a note lights up for a moment, so that
// nobody has to look for it.

type Range = { from: number; to: number }
type Lit = Range & { batch: number; until: number }

/** A little longer than it takes them to fade in style.css. */
const duration = 3000
let batches = 0

const light = StateEffect.define<Lit[]>()
const over = StateEffect.define<null>()
const isOver = ({ until }: Lit) => until <= Date.now()

const lit = StateField.define<readonly Lit[]>({
  create: () => [],
  update(all, { changes, docChanged, effects }) {
    if (all.length && docChanged)
      all = all
        .map((one) => ({ ...one, from: changes.mapPos(one.from, 1), to: changes.mapPos(one.to, -1) }))
        .filter(({ from, to }) => to > from)
    for (const effect of effects) {
      if (effect.is(light)) all = [...all, ...effect.value]
      // Taking one away earlier would let the others start again.
      if (effect.is(over) && all.every(isOver)) all = []
    }
    return all
  },
})

/** How much further the light goes than the letters, in pixels. */
const edge = 4
/** A light that is drawn anew goes on fading where it was. */
class Light extends RectangleMarker {
  until = 0
  override draw() {
    const el = super.draw()
    el.style.animationDelay = this.until - duration - Date.now() + 'ms'
    return el
  }
}
const lights = layer({
  above: true,
  class: 'stream-glow',
  update: ({ state, startState }) => state.field(lit).length + startState.field(lit).length > 0,
  markers(view) {
    // Someone may have left the note before it was over, and come back.
    const all = view.state.field(lit).filter((one) => !isOver(one))
    if (!all.length) return []
    const { left, top } = view.scrollDOM.getBoundingClientRect()
    const { scrollLeft, scrollTop } = view.scrollDOM
    return all.flatMap(({ from, to, batch, until }) =>
      linesOf(view, from, to).map((line) => {
        const mark = new Light(
          // Another name for each batch keeps the light of the others as it is.
          'stream-new stream-new-' + batch,
          line.left - left + scrollLeft - edge,
          line.top - top + scrollTop,
          line.right - line.left + 2 * edge,
          line.bottom - line.top,
        )
        mark.until = until
        return mark
      }),
    )
  },
})

let current: EditorView | undefined

/** Light up some lines of the open note, counted from 0. */
export function lightUp(lines: readonly number[]) {
  const view = current
  const { doc } = view?.state ?? {}
  if (!view || !doc) return
  const batch = ++batches
  const until = Date.now() + duration
  const all: Lit[] = []
  for (const i of lines.toSorted((a, b) => a - b)) {
    if (i < 0 || i >= doc.lines) continue
    const { from, to, text } = doc.line(i + 1)
    // A line such as the one below the head of a table has nothing to show.
    if (!/[\p{L}\d]/u.test(text)) continue
    // Several lines can make one formula, which lights up once.
    const above = all.at(-1)
    if (above?.to === from - 1) above.to = to
    else all.push({ from: from + text.search(/\S/), to, batch, until })
  }
  if (!all.length) return
  view.dispatch({ effects: light.of(all) })
  setTimeout(() => {
    if (view.state.field(lit, false)?.length) view.dispatch({ effects: over.of(null) })
  }, duration + 50)
}

/** The lines that a change brings into a note. */
function newLines({ startState, newDoc, changes }: Transaction) {
  const old = new Set(startState.doc.iterLines())
  const found = new Set<number>()
  changes.iterChangedRanges((_from, _to, from, to) => {
    const last = newDoc.lineAt(to).number
    for (let number = newDoc.lineAt(from).number; number <= last; number++)
      if (!old.has(newDoc.line(number).text)) found.add(number - 1)
  })
  return [...found]
}

/** Shows what lights up, such as what the agent writes into the open note while it is `sorting`. */
export function glow(sorting: () => boolean): Extension {
  return [
    lit,
    lights,
    ViewPlugin.define((view) => {
      current = view
      // Words get another width when their font arrives.
      const measure = () => view.state.field(lit).length && view.dispatch({})
      document.fonts.addEventListener('loadingdone', measure)
      return {
        update({ transactions }) {
          if (!sorting()) return
          const lines = transactions.filter((tr) => tr.isUserEvent('agent')).flatMap(newLines)
          // The editor is not done with this change yet.
          if (lines.length) queueMicrotask(() => lightUp(lines))
        },
        destroy() {
          document.fonts.removeEventListener('loadingdone', measure)
          if (current === view) current = undefined
        },
      }
    }),
  ]
}
