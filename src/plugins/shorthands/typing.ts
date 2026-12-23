import { isolateHistory } from '@codemirror/commands'
import { Prec, StateEffect, StateField, type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { allMacros } from '../../core/macros'
import { finishWord } from '../../editor/composing'
import { formulaAt } from '../../editor/math'
import { edit, editAgain, editFirst, inserting, repeating, takeBack } from '../../editor/vim'
import { addClosers, android, escaped, plainTyping } from '../tex/pairs'
import { expand, wordsAround } from './rules'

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
type Words = { from: number; to: number }
const setWords = StateEffect.define<Words>()
const quotedWords = StateField.define<Words | undefined>({
  create: () => undefined,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setWords)) return effect.value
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
const named = /\\(?:text|math|operatorname)\w*\*?\{[^{}]*\}?/g
// A word such as "month", the end of "what" or "e.g.,", or an amount with a
// quote or dots.
const prose = new RegExp(
  [
    /(?:^[\d.,]*|[\s/])[a-z]{3}(?![a-z]{0,2}$)/,
    /(?:^|[^a-z\\])[ctw]ha$/,
    /[a-z]\.[a-z]\.,?$/,
    /^[\d.,]+["”]/,
    /^\d(?:[\d.,]*\d)?[a-z+%]*\s*\.\.$/,
  ]
    .map(({ source }) => source)
    .join('|'),
  'i',
)
// Another amount in front of this one.
const price = /\$\d[\d.,]*(?:\s+(?:and|or|to))?[^\w$]*$/

/**
 * The formula around the cursor. Without its second dollar, "$2x" may also be a
 * price in a sentence. Then the text so far has to look like math.
 */
function formulaHere(state: EditorState, typed: string) {
  const { head } = state.selection.main
  const formula = formulaAt(state, head)
  if (!formula || formula.closed || formula.display) return formula
  const before = state.sliceDoc(formula.start, head).replace(named, '\\x ')
  const math = quote.test(typed) ? /[\\^_=<>]/ : /\w/
  const sentence = state.sliceDoc(state.doc.lineAt(formula.from).from, formula.from)
  return math.test(before) && !prose.test(before) && !price.test(sentence) ? formula : undefined
}

const put = (from: number, to: number, insert: string, back = 0) => ({
  changes: { from, to, insert },
  selection: { anchor: from + insert.length - back },
  scrollIntoView: true,
})
const typing = (at: number, typed: string): TransactionSpec => ({
  ...put(at, at, typed),
  userEvent: 'input.type',
})

/** Read the text up to the cursor and put what a shorthand at its end stands for in its place. */
const shorthand = editAgain('Shorthand', ({ state }) => {
  const { head } = state.selection.main
  const formula = formulaAt(state, head)
  if (!formula) return undefined
  const before = state.sliceDoc(formula.start, head)
  const words = quote.test(before.slice(-1))
  let { from, insert } = expand(before, ownMacros()) ?? { from: before.length - 1, insert: '' }
  if (words) insert = '\\text{}'
  if (before.endsWith('…')) insert = '\\dots'
  if (!insert) return undefined
  // Letters behind it would become part of the name. Phones don't tell of them in time.
  if (insert === '\\dots' && (android || /[a-z]/i.test(state.sliceDoc(head, head + 1)))) insert += ' '
  from += formula.start
  const { changes, selection, scrollIntoView } = put(from, head, insert, Number(words))
  const { anchor } = selection
  const to = from + insert.length
  const effects = [
    setMade.of({ from, to, typed: state.sliceDoc(from, head) }),
    ...(words ? [addClosers.of([{ from: anchor, to }]), setWords.of({ from: anchor, to: anchor })] : []),
  ]
  // One undo brings back what was typed.
  const annotations = isolateHistory.of('full')
  return { changes, selection, scrollIntoView, effects, annotations, userEvent: 'input.shorthand' }
})
function replace(view: EditorView) {
  const spec = shorthand.edit(view)
  if (spec) editFirst(view, shorthand, spec)
}

/** The second quote leaves the words that the first one has opened. */
function leaveWords(view: EditorView) {
  const { state } = view
  const { head, empty } = state.selection.main
  if (!empty || state.field(quotedWords)?.to !== head || state.sliceDoc(head, head + 1) !== '}')
    return false
  if (escaped.test(state.sliceDoc(Math.max(0, head - 9), head))) return false
  edit(view, { selection: { anchor: head + 1 }, scrollIntoView: true, userEvent: 'select' })
  return true
}

/** Quotes in a formula hold ordinary text. */
function quoted(view: EditorView, { start, end }: { start: number; end: number }) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  const before = state.sliceDoc(start, from)
  if (escaped.test(before)) return false
  const around = wordsAround(before)
  if (around) {
    // Someone deleted the end of the words to correct them.
    const open = empty && around === 'text' && !/^[^{}]*\}/.test(state.sliceDoc(to, end))
    if (open) edit(view, typing(from, '}'))
    return open
  }
  if (inPlainQuotes(before)) return false
  if (empty) {
    edit(view, typing(from, '"'))
    replace(view)
  } else edit(view, { ...put(from, to, `\\text{${state.sliceDoc(from, to)}}`), userEvent: 'input.type' })
  return true
}
/** Whether the last quote in a formula is just a quote, which takes the next one with it. */
const inPlainQuotes = (before: string) => before.split(/(?<!\\)["“”„]/).length % 2 === 0

/** The first quote after a dollar may stand in a sentence. The second one tells. */
function quotedFirst(view: EditorView) {
  const { state } = view
  const { head, empty } = state.selection.main
  const formula = empty && formulaAt(state, head)
  if (!formula || formula.display) return false
  const before = state.sliceDoc(formula.start, head)
  const [, number, words] = /^(\d[\d.,]*\s*[-+*=<>(]\s*)?["“”„]([a-z][^"“”„$\\]*)$/i.exec(before) ?? []
  if (!words) return false
  edit(view, typing(head, '"'))
  const from = formula.start + (number?.length ?? 0)
  edit(view, {
    ...put(from, head + 1, `\\text{${words}}`),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.shorthand',
  })
  return true
}

/**
 * In "x_1,...,x_n" and "x_1,..,x_n", the comma and the first dot were no
 * shorthand, and neither were those in "[0,.5]".
 */
function notBold(view: EditorView, last: Made, head: number, typed: string) {
  if (!last.typed.endsWith(',.')) return false
  const next = last.dot ? /[.,]/ : /\d/
  if (!next.test(typed)) {
    if (typed !== '.' || last.dot || head !== last.to) return false
    // The end of a sentence, so far.
    edit(view, { ...typing(head, typed), effects: setMade.of({ ...last, dot: true }) })
    return true
  }
  if (head !== last.to + Number(!!last.dot)) return false
  const literal = last.typed + (last.dot ? '.' : '') + typed
  takeBack(view, shorthand, { ...put(last.from, head, literal), userEvent: 'input.type' }, typed)
  if (typed === '.') replace(view)
  return true
}

function type(view: EditorView, from: number, to: number, typed: string) {
  if (!/^[a-z\d.,…"“”„]$/i.test(typed) || !plainTyping(view, from, to, typed)) return false
  const { state } = view
  const { head, empty } = state.selection.main
  if (state.selection.ranges.length > 1) return false
  const last = state.field(made)
  if (
    /[a-z]/i.test(typed) &&
    last?.to === head &&
    /(?:\.{3}|…)$/.test(last.typed) &&
    !/\s/.test(state.sliceDoc(head - 1, head))
  ) {
    edit(view, typing(head, ' ' + typed))
    return true
  }
  if (last && notBold(view, last, head, typed)) return true
  // Most characters end no shorthand.
  if (!/[trecbl.,…"“”„]/.test(typed)) return false
  if (quote.test(typed) && (leaveWords(view) || quotedFirst(view))) return true
  const formula = formulaHere(state, typed)
  if (!formula) return false
  if (quote.test(typed)) return quoted(view, formula)
  const before = state.sliceDoc(formula.start, head)
  if (!empty || wordsAround(before) || inPlainQuotes(before)) return false
  if (typed !== '…' && !expand(before + typed, ownMacros())) return false
  edit(view, typing(head, typed))
  replace(view)
  return true
}

/** Backspace right behind a shorthand gives back what was typed. */
function giveBack(view: EditorView) {
  const { state } = view
  const { head, empty } = state.selection.main
  if (!empty || !inserting(view) || repeating()) return false
  const last = state.field(made)
  if (last && !last.dot) {
    const spec = put(last.from, last.to, last.typed)
    takeBack(view, shorthand, { ...spec, userEvent: 'delete.backward' }, '')
    return true
  }
  // Without words between them, the quotes go together.
  const words = state.field(quotedWords)
  const from = head - '\\text{'.length
  if (words?.from !== head || words.to !== head || state.sliceDoc(from, head + 1) !== '\\text{}')
    return false
  edit(view, { ...put(from, head + 1, ''), userEvent: 'delete.backward' }, true)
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
  if (!before || wordsAround(before) || !expand(before, ownMacros())) return
  setTimeout(() => {
    const same = () => view.state.doc.eq(state.doc) && view.state.selection.eq(state.selection)
    if (!same()) return
    finishWord(view)
    if (same()) replace(view)
  })
})

export const shorthandTyping = [
  made,
  quotedWords,
  Prec.high(EditorView.inputHandler.of(type)),
  Prec.highest(keymap.of([{ key: 'Backspace', run: giveBack, shift: giveBack }])),
  onPhones,
]
