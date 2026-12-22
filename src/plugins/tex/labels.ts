import type { CompletionContext } from '@codemirror/autocomplete'
import type { PluginEditor } from '../../core/pluginEditor'
import type { Suggestion, Suggestions } from '../../editor/completion'
import { inCode } from '../../editor/math'
import { describeLabel, namesIn, type Label } from '../../notebook/labels'
import { noteTitle } from '../../notebook/notebook'
import { typedBefore } from './suggestions'

function ownLabels(editor: PluginEditor): Suggestion[] {
  const note = { path: editor.position().path, text: editor.text() }
  return Array.from(namesIn(note.text).labels, ([name, at]) => ({
    label: name,
    detail: describeLabel({ note, at }),
  }))
}

/** Labels of other notes, unless the open one uses the same name. */
function otherLabels(editor: PluginEditor, own: readonly Suggestion[]): Suggestion[] {
  const taken = new Set(own.map(({ label }) => label))
  const notes = new Map<string, Label[]>()
  for (const label of editor.otherLabels()) {
    if (taken.has(label.name)) continue
    const others = notes.get(label.name)
    if (others) others.push(label)
    else notes.set(label.name, [label])
  }
  return Array.from(notes, ([name, [label, ...others]]) => ({
    label: name,
    detail: others.length
      ? `in ${others.length + 1} notes`
      : noteTitle(label.note.path) + ' · ' + describeLabel(label),
    boost: -99,
  }))
}

/** Suggest labels in `\ref{` and `\eqref{`, first those of the open note. */
export const labelSuggestions =
  (editor: PluginEditor) =>
  (context: CompletionContext): Suggestions | null => {
    const group = typedBefore(context, /\\(?:eq)?ref\s*\{[^{}\n]*$/)
    if (!group || inCode(context.state, context.pos)) return null
    const own = ownLabels(editor)
    const all = [...own, ...otherLabels(editor, own)]
    if (!all.length) return null
    return {
      from: group.from + group.text.indexOf('{') + 1,
      options: all.map((option, i) => ({
        ...option,
        close: '}',
        sortText: String(i).padStart(6, '0'),
      })),
      validFor: /^[^{}\n]*$/,
    }
  }
