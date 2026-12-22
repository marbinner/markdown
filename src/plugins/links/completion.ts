import type { CompletionContext } from '@codemirror/autocomplete'
import type { PluginEditor } from '../../core/pluginEditor'
import type { Suggestions } from '../../editor/completion'
import { formulaAt, inCode } from '../../editor/math'
import { headings, relativePath, resolveLink } from '../../notebook/links'

/** Suggest notes after `](` and the headings of one after its `#`. */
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
        options: headings(text).map(({ title, name }, i) => ({
          label: name,
          displayLabel: title,
          close: ')',
          sortText: String(i).padStart(6, '0'),
        })),
        validFor: /^[^()\n]*$/,
      }
    }
    return {
      from: match.from + 2,
      options: editor
        .notes()
        .filter(({ path }) => path !== here)
        .map(({ path }) => ({ label: path, apply: relativePath(here, path), close: ')' })),
      validFor: /^[^()#\n]*$/,
    }
  }
