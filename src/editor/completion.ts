import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  CompletionContext,
  completionKeymap,
  completionStatus,
  moveCompletionSelection,
  pickedCompletion,
  selectedCompletion,
  type Completion,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete'
import { Prec } from '@codemirror/state'
import { keymap, type EditorView } from '@codemirror/view'
import { logProblem } from '../core/problems'
import { finishWord } from './composing'
import { edit, inserting } from './vim'

/** One row in the list. Without `apply`, choosing it inserts the label. */
export type Suggestion = Completion & {
  /** Drawn in front of the label. */
  picture?: () => Node
  /** The mark that ends this place, such as a bracket. The cursor goes behind it. */
  close?: string
  /** Open the list again after choosing this one. */
  more?: boolean
}
export type Suggestions = Omit<CompletionResult, 'options' | 'update'> & {
  options: readonly Suggestion[]
  update?: (...args: Parameters<NonNullable<CompletionResult['update']>>) => Suggestions | null
}
/** Offers text for the cursor, or nothing. */
export type Suggest = (context: CompletionContext) => Suggestions | null | Promise<Suggestions | null>

type Row = Suggestion & { text?: string }

function insert(view: EditorView, row: Row, from: number, to: number) {
  const { close = '' } = row
  const closed = view.state.sliceDoc(to, to + close.length) === close
  const text = row.text! + close
  edit(view, {
    changes: { from, to: closed ? to + close.length : to, insert: text },
    selection: { anchor: from + text.length },
    annotations: pickedCompletion.of(row),
    scrollIntoView: true,
    userEvent: 'input.complete',
  })
}

// One plugin that fails must not take others with it, or the key that was pressed.
function failed(error: unknown) {
  logProblem('Suggestions failed', error)
  return null
}
function rows(result: Suggestions | null): CompletionResult | null {
  if (!result) return null
  const { update } = result
  return {
    ...result,
    options: result.options.map((option): Row => {
      const { apply = option.label } = option
      const own = typeof apply === 'function'
      const choose = own ? apply : insert
      return {
        ...option,
        text: own ? undefined : apply,
        apply(view: EditorView, ...row: [Row, number, number]) {
          finishWord(view)
          choose(view, ...row)
        },
      }
    }),
    update:
      update &&
      ((...args) => {
        try {
          return rows(update(...args))
        } catch (error) {
          return failed(error)
        }
      }),
  }
}

/** Ask only while someone types, and expect that it may fail. */
export function guard(suggest: Suggest): CompletionSource {
  return (context) => {
    // Vim's own edits look like typing, too.
    if (context.view && !inserting(context.view)) return null
    try {
      const result = suggest(context)
      return result instanceof Promise ? result.then(rows).catch(failed) : rows(result)
    } catch (error) {
      return failed(error)
    }
  }
}

type Answer = CompletionResult | null

/**
 * Ask all plugins as one. CodeMirror would ask those without an answer again
 * for every letter, and the open list would ignore its keys until they are done.
 */
export function together(sources: readonly CompletionSource[]): CompletionSource {
  function merge(answers: Answer[]): Answer {
    const [first, ...others] = answers.filter((answer) => answer !== null)
    const same = others.filter(({ from }) => from === first.from)
    if (!same.length) return first ?? null
    return { from: first.from, options: [first, ...same].flatMap(({ options }) => options) }
  }
  return (context) => {
    const answers = sources.map((source) => source(context))
    const ready = answers.filter((answer): answer is Answer => !(answer instanceof Promise))
    return ready.length === answers.length ? merge(ready) : Promise.all(answers).then(merge)
  }
}

// Close the list if all of the selected suggestion is in the text already.
function closeFinished(view: EditorView) {
  const { state } = view
  const { text, close } = (selectedCompletion(state) ?? {}) as Partial<Row>
  const { head } = state.selection.main
  const finished = !!text && !close && state.sliceDoc(head - text.length, head) === text
  return finished && closeCompletion(view)
}

/**
 * The list of suggestions, which all plugins share. It reads `sources` every
 * time, so plugins can come and go while notes are open.
 */
export function completion() {
  const sources: CompletionSource[] = []
  const ask = together(sources)
  function add(suggest: Suggest) {
    const source = guard(suggest)
    sources.push(source)
    return () => sources.splice(sources.indexOf(source), 1)
  }
  // Fast typists press Tab before the list is there.
  function takeFirst(view: EditorView) {
    const { state } = view
    if (completionStatus(state) !== 'pending') return false
    const { head } = state.selection.main
    const result = ask(new CompletionContext(state, head, false, view))
    if (!result || result instanceof Promise) return false
    const typed = state.sliceDoc(result.from, head)
    const row: Row | undefined =
      result.options.find(({ label }) => label.startsWith(typed)) ??
      result.options.find(({ label }) => label.toLowerCase().includes(typed.toLowerCase()))
    if (typeof row?.apply !== 'function') return false
    if (row.text === typed && !row.close) return closeCompletion(view)
    row.apply(view, row, result.from, head)
    return true
  }

  const extension = [
    autocompletion({
      override: [ask],
      activateOnTypingDelay: 0,
      activateOnCompletion: (option: Suggestion) => !!option.more,
      interactionDelay: 0,
      maxRenderedOptions: 50,
      icons: false,
      defaultKeymap: false,
      addToOptions: [{ render: ({ picture }: Suggestion) => picture?.() ?? null, position: 20 }],
    }),
    Prec.highest(
      keymap.of([
        // Behind a complete command, Enter is a line break.
        { key: 'Enter', run: (view) => !closeFinished(view) && acceptCompletion(view) },
        { key: 'Tab', run: (view) => closeFinished(view) || acceptCompletion(view) || takeFirst(view) },
        { key: 'Ctrl-n', run: moveCompletionSelection(true) },
        { key: 'Ctrl-p', run: moveCompletionSelection(false) },
        ...completionKeymap.filter(({ key }) => key !== 'Enter'),
      ]),
    ),
  ]
  return { add, extension }
}
