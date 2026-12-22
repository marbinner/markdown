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

// Take the suggestion, unless all of it is in the text already. Then Enter
// adds the line that the writer wants, and Tab does what it always does.
function take(view: EditorView) {
  const { state } = view
  const row = selectedCompletion(state) as Row | null
  const { head } = state.selection.main
  if (!row?.text || state.sliceDoc(head - row.text.length, head) !== row.text)
    return acceptCompletion(view)
  closeCompletion(view)
  return false
}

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
  // Fast typists press Tab before the list is there.
  function takeFirst(view: EditorView) {
    const { state } = view
    if (completionStatus(state) !== 'pending') return false
    const { head } = state.selection.main
    for (const source of sources) {
      const result = source(new CompletionContext(state, head, false, view))
      if (!result || 'then' in result) continue
      const typed = state.sliceDoc(result.from, head)
      const { options } = result
      const row: Row | undefined =
        options.find(({ label }) => label.startsWith(typed)) ??
        options.find(({ label }) => label.toLowerCase().includes(typed.toLowerCase()))
      if (!row || (row.text === typed && !row.close) || typeof row.apply !== 'function') continue
      row.apply(view, row, result.from, head)
      return true
    }
    return false
  }
  const extension = [
    EditorView.editorAttributes.of(({ state }): Record<string, string> =>
      completionStatus(state) === 'active' ? { class: 'suggesting' } : {},
    ),
    autocompletion({
      override: sources,
      activateOnTypingDelay: 60,
      activateOnCompletion: (option: Suggestion) => !!option.more,
      interactionDelay: 0,
      maxRenderedOptions: 50,
      icons: false,
      defaultKeymap: false,
      addToOptions: [{ render: ({ picture }: Suggestion) => picture?.() ?? null, position: 20 }],
    }),
    Prec.highest(
      keymap.of([
        { key: 'Enter', run: take },
        { key: 'Tab', run: (view) => take(view) || takeFirst(view) },
        { key: 'Ctrl-n', run: moveCompletionSelection(true) },
        { key: 'Ctrl-p', run: moveCompletionSelection(false) },
        ...completionKeymap.filter(({ key }) => key !== 'Enter'),
      ]),
    ),
  ]
  return { add, extension }
}
