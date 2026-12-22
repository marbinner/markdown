import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  CompletionContext,
  completionKeymap,
  completionStatus,
  currentCompletions,
  moveCompletionSelection,
  pickedCompletion,
  selectedCompletion,
  type Completion,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete'
import { Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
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
function rows(result: Suggestions | null): CompletionResult | null {
  if (!result) return null
  const { update } = result
  return {
    ...result,
    options: result.options.map((option): Row =>
      typeof option.apply === 'function'
        ? option
        : { ...option, text: option.apply ?? option.label, apply: insert },
    ),
    update: update && ((...args) => rows(update(...args))),
  }
}

/** Ask only while someone types. One that fails must not take others with it, or the key pressed. */
export function guard(suggest: Suggest): CompletionSource {
  function failed(error: unknown) {
    console.error('Suggestions failed', error)
    return null
  }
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

// The state doesn't tell this while the list is catching up with the text.
const opened = (view: EditorView) => !!view.dom.querySelector('.cm-tooltip-autocomplete')

/**
 * The list of suggestions, which all plugins share. CodeMirror reads `sources`
 * at every change, so plugins can come and go while notes are open.
 */
export function completion() {
  const sources: CompletionSource[] = []
  function add(suggest: Suggest) {
    const source = guard(suggest)
    sources.push(source)
    return () => sources.splice(sources.indexOf(source), 1)
  }
  // Take a suggestion. Tells whether that added text or all of it was there already.
  function take(view: EditorView): 'added' | 'there' | undefined {
    const { state } = view
    const { head } = state.selection.main
    const there = ({ text, close }: Row, from: number) => !close && text === state.sliceDoc(from, head)
    function done() {
      closeCompletion(view)
      return 'there' as const
    }
    const selected = selectedCompletion(state) as Row | null
    if (selected?.text && there(selected, head - selected.text.length)) return done()
    if (acceptCompletion(view)) return 'added'
    // Fast typists don't wait until the list has caught up with them.
    if (completionStatus(state) !== 'pending') return undefined
    for (const source of sources) {
      const result = source(new CompletionContext(state, head, false, view))
      if (!result || 'then' in result) continue
      const typed = state.sliceDoc(result.from, head)
      const { options } = result
      const row: Row | undefined =
        options.find(({ label }) => label.startsWith(typed)) ??
        options.find(({ label }) => label.toLowerCase().includes(typed.toLowerCase()))
      if (typeof row?.apply !== 'function') continue
      if (there(row, result.from)) return done()
      row.apply(view, row, result.from, head)
      return 'added'
    }
    return undefined
  }

  const extension = [
    EditorView.editorAttributes.of(({ state }): Record<string, string> =>
      currentCompletions(state).length ? { class: 'suggesting' } : {},
    ),
    autocompletion({
      override: sources,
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
        { key: 'Enter', run: (view) => opened(view) && take(view) === 'added' },
        { key: 'Tab', run: (view) => !!take(view) },
        { key: 'Ctrl-n', run: moveCompletionSelection(true) },
        { key: 'Ctrl-p', run: moveCompletionSelection(false) },
        ...completionKeymap.filter(({ key }) => key !== 'Enter'),
      ]),
    ),
  ]
  return { add, extension }
}
