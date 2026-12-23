import { isolateHistory } from '@codemirror/commands'
import { Prec, StateEffect, StateField, type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { allMacros } from '../../core/macros'
import { finishWord } from '../../editor/composing'
import { formulaAt } from '../../editor/math'
import { edit, inserting, repeating } from '../../editor/vim'
import { addClosers, android, plainTyping } from '../tex/pairs'
import { expand, wordsAround, type Shorthand } from './rules'

/** What just took the place of a shorthand, until the next edit. */
type Made = { from: number; to: number; typed: string; dot?: boolean }
const setMade = StateEffect.define<Made>()
const made = StateField.define<Made | undefined>({
  create: () => undefined,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setMade)) return effect.value
    return tr.docChanged || tr.selection ? undefined : value
  },
})

/** The words that a quote has opened and the next one closes, while the cursor is there. */
const setQuoted = StateEffect.define<{ from: number; to: number }>()
const inQuotes = StateField.define<{ from: number; to: number } | undefined>({
  create: () => undefined,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setQuoted)) return effect.value
    if (!value || (!tr.docChanged && !tr.selection)) return value
    const [from, to] = [tr.changes.mapPos(value.from, -1), tr.changes.mapPos(value.to, 1)]
    const { head } = tr.newSelection.main
    return from <= head && head <= to ? { from, to } : undefined
  },
})

function ownMacros() {
  const names = new Map<string, boolean>()
  for (const line of allMacros().split('\n')) {
    const [, name, body] = /^\s*\\([a-zA-Z]+)\s*=(.*)$/.exec(line) ?? []
    if (name) names.set(name, !/#\d/.test(body))
  }
  return names
}

const quote = /^["“”„]$/
// A word such as "month", the end of "what" or "e.g.,", an amount with dots, or
// another price in front.
const prose =
  /(?:^[\d.,]*|[\s/])[a-z]{3}(?![a-z]{0,2}$)|(?:^|[^a-z\\])[ctw]ha$|[a-z]\.[a-z]\.,?$|^\d(?:[\d.,]*\d)?[a-z+%]*\.\.$/i
const price = /\$\d[\d.,]*(?:\s+(?:and|or|to))?[^\w$]*$/

/**
 * The formula around the cursor. Without its second dollar, "$2x" may also be a
 * price in a sentence. Then the text so far has to look like math.
 */
function formulaHere(state: EditorState, typed: string) {
  const { head } = state.selection.main
  const formula = formulaAt(state, head)
  if (!formula || formula.closed || formula.display) return formula
  const before = state.sliceDoc(formula.start, head)
  const math = quote.test(typed) ? /[\\^_=<>]/ : /\w/
  const sentence = state.sliceDoc(state.doc.lineAt(formula.from).from, formula.from)
  return math.test(before) && !prose.test(before) && !price.test(sentence) ? formula : undefined
}
const wordsHere = (state: EditorState, start: number) =>
  wordsAround(state.sliceDoc(start, state.selection.main.head))

const typing = (at: number, typed: string): TransactionSpec => ({
  changes: { from: at, insert: typed },
  selection: { anchor: at + typed.length },
  scrollIntoView: true,
  userEvent: 'input.type',
})

/** Put what a shorthand stands for in its place. One undo brings back what was typed. */
function replace(view: EditorView, { from, insert }: Shorthand, typed: string, inside = 0) {
  const { head } = view.state.selection.main
  const to = from + insert.length
  const at = to - inside
  const marks = inside ? [addClosers.of([{ from: at, to }]), setQuoted.of({ from: at, to: at })] : []
  edit(view, {
    changes: { from, to: head, insert },
    selection: { anchor: at },
    effects: [setMade.of({ from, to, typed }), ...marks],
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input.shorthand',
  })
}

/** Quotes in a formula hold ordinary text. The second one leaves it. */
function quoted(view: EditorView, start: number) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  if (wordsHere(state, start)) {
    if (!empty || state.field(inQuotes)?.to !== to || state.sliceDoc(to, to + 1) !== '}') return false
    edit(view, { selection: { anchor: to + 1 }, scrollIntoView: true, userEvent: 'select' })
    return true
  }
  if (!empty) {
    const insert = `\\text{${state.sliceDoc(from, to)}}`
    edit(view, {
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      scrollIntoView: true,
      userEvent: 'input.type',
    })
    return true
  }
  edit(view, typing(from, '"'))
  replace(view, { from, insert: '\\text{}' }, '"', 1)
  return true
}

/** In "x_1,...,x_n" and "x_1,..,x_n", the comma and the first dot were no shorthand. */
function dotsAfterAll(view: EditorView, last: Made, head: number, typed: string) {
  if (!last.typed.endsWith(',.')) return false
  if (!last.dot) {
    // The end of a sentence, so far.
    if (typed !== '.' || head !== last.to) return false
    edit(view, { ...typing(head, typed), effects: setMade.of({ ...last, dot: true }) })
    return true
  }
  if (!/[.,]/.test(typed) || head !== last.to + 1) return false
  edit(view, typing(head, typed))
  const literal = last.typed + '.' + typed
  const insert = typed === '.' ? last.typed.slice(0, -1) + '\\dots' : literal
  replace(view, { from: last.from, insert }, literal)
  return true
}

function type(view: EditorView, from: number, to: number, typed: string) {
  if (!/^[a-z\d.,…"“”„]$/i.test(typed) || !plainTyping(view, from, to, typed)) return false
  const { state } = view
  const { empty, head } = state.selection.main
  const last = state.field(made)
  // Letters behind \dots would become part of its name.
  if (/[a-z]/i.test(typed) && last?.to === head && last.typed.endsWith('...')) {
    edit(view, typing(head, ' ' + typed))
    return true
  }
  // A decimal such as .5 comes after a comma, not a bold letter.
  if (/\d/.test(typed) && last?.to === head && last.typed.endsWith(',.')) {
    edit(view, typing(head, typed))
    replace(view, { from: last.from, insert: last.typed + typed }, last.typed + typed)
    return true
  }
  // Most characters end no shorthand.
  if (!/[trecbl.,…"“”„]/.test(typed)) return false
  const formula = formulaHere(state, typed)
  if (!formula) return false
  if (quote.test(typed)) return quoted(view, formula.start)
  const before = state.sliceDoc(formula.start, head)
  if (!empty || wordsAround(before)) return false

  if (last && dotsAfterAll(view, last, head, typed)) return true
  const shorthand =
    typed === '…' ? { from: before.length, insert: '\\dots' } : expand(before + typed, ownMacros())
  if (!shorthand) return false
  edit(view, typing(head, typed))
  const start = formula.start + shorthand.from
  replace(view, { ...shorthand, from: start }, view.state.sliceDoc(start, head + 1))
  return true
}

/** Backspace right behind a shorthand gives back what was typed. */
function giveBack(view: EditorView) {
  const { state } = view
  const last = state.field(made)
  const { head, empty } = state.selection.main
  if (!last || last.dot || !empty || !inserting(view) || repeating()) return false
  if (head > last.to || head < last.from) return false
  const { from, to, typed } = last
  edit(
    view,
    {
      changes: { from, to, insert: typed },
      selection: { anchor: from + typed.length },
      scrollIntoView: true,
      userEvent: 'delete.backward',
    },
    true,
  )
  return true
}

/**
 * The keyboard of an Android phone holds on to a word until it is done, so the
 * letters of "xhat" don't come one by one.
 */
const onPhones = EditorView.updateListener.of(({ docChanged, view, state }) => {
  if (!android || !docChanged || !view.composing || !inserting(view)) return
  const { head, empty } = state.selection.main
  if (!empty || !/[a-z]{3}$/i.test(state.sliceDoc(Math.max(0, head - 3), head))) return
  const formula = formulaHere(state, '')
  const before = formula && state.sliceDoc(formula.start, head)
  if (!before || wordsAround(before)) return
  const shorthand = expand(before, ownMacros())
  if (!shorthand) return
  setTimeout(() => {
    const same = () => view.state.doc.eq(state.doc) && view.state.selection.eq(state.selection)
    if (!same()) return
    finishWord(view)
    const from = formula.start + shorthand.from
    if (same()) replace(view, { ...shorthand, from }, before.slice(shorthand.from))
  })
})

export const shorthandTyping = [
  made,
  inQuotes,
  Prec.high(EditorView.inputHandler.of(type)),
  Prec.highest(keymap.of([{ key: 'Backspace', run: giveBack }])),
  onPhones,
]
