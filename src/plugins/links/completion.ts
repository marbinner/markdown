import { autocompletion, acceptCompletion, type CompletionContext } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { Prec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import type { PluginEditor } from '../../core/pluginEditor'
import { relativePath } from '../../notebook/links'

export function completeLinks(editor: PluginEditor) {
  function complete(context: CompletionContext) {
    const match = context.matchBefore(/\]\([^()\n]*$/)
    if (!match) return null
    const { state, pos } = context
    const line = state.doc.lineAt(pos)
    if (!/(?<!!)\[[^\[\]]*$/.test(state.sliceDoc(line.from, match.from))) return null
    for (let node = syntaxTree(state).resolveInner(pos, -1); ;) {
      if (['FencedCode', 'CodeBlock', 'InlineCode'].includes(node.name)) return null
      if (!node.parent) break
      node = node.parent
    }
    const here = editor.position().path
    return {
      from: match.from + 2,
      options: editor
        .notes()
        .filter((n) => n.path !== here)
        .map((n) => ({
          label: n.path,
          type: 'text',
          apply: relativePath(here, n.path) + (state.sliceDoc(pos, pos + 1) === ')' ? '' : ')'),
        })),
    }
  }
  return [
    autocompletion({
      override: [complete],
      activateOnTypingDelay: 90,
      interactionDelay: 0,
      icons: false,
    }),
    Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
  ]
}
