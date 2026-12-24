import type { CompletionContext } from '@codemirror/autocomplete'
import type { PluginEditor } from '../../core/pluginEditor'
import type { Suggestion, Suggestions } from '../../editor/completion'
import { formulaAt, inCode } from '../../editor/math'
import { describeLabel, namesIn } from '../../notebook/labels'
import { headings, relativePath, resolveLink } from '../../notebook/links'
import { isArchive } from '../../notebook/stream'

// What a label can hold but an address cannot.
const address = (name: string) => name.replace(/[ ()]/g, (mark) => '%' + mark.charCodeAt(0).toString(16))

/** The headings of a note, and then its labels. */
function places(path: string, text: string): Suggestion[] {
  const found = headings(text).map(({ title, name }): Suggestion => ({
    label: name,
    displayLabel: title,
  }))
  for (const [label, at] of namesIn(text).labels)
    found.push({ label, apply: address(label), detail: describeLabel({ note: { path, text }, at }) })
  return found.map((option, i) => ({ ...option, close: ')', sortText: String(i).padStart(6, '0') }))
}

/** Suggest notes after `](` and the places in one after its `#`. */
export const linkSuggestions =
  (editor: PluginEditor) =>
  (context: CompletionContext): Suggestions | null => {
    const match = context.matchBefore(/\]\([^()\n]*$/)
    if (!match) return null
    const { state, pos } = context
    const line = state.doc.lineAt(pos)
    if (!/(?<!!)\[[^\[\]]*$/.test(state.sliceDoc(line.from, match.from))) return null
    if (inCode(state, pos) || formulaAt(state, pos)?.closed) return null

    const here = editor.position().path
    const hash = match.text.indexOf('#')
    if (hash >= 0) {
      const target = resolveLink(here, match.text.slice(2, hash) || relativePath(here, here))
      if (!target || 'url' in target) return null
      const text =
        target.path === here
          ? editor.text()
          : editor.notes().find(({ path }) => path === target.path)?.text
      if (!text) return null
      return {
        from: match.from + hash + 1,
        options: places(target.path, text),
        validFor: /^[^()\n]*$/,
      }
    }
    return {
      from: match.from + 2,
      options: editor
        .notes()
        // Hardly anyone links to a day in the archive, and there are many.
        .filter(({ path }) => path !== here && !isArchive(path))
        .map(({ path }) => ({ label: path, apply: relativePath(here, path), close: ')' })),
      validFor: /^[^()#\n]*$/,
    }
  }
