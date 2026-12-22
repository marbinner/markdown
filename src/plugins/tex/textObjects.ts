import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { Vim } from '@replit/codemirror-vim'
import { displayFormulas, formulaAt, inlineFormulas } from '../../editor/math'
import { environments } from './environments'

/** Something with marks around it, from `from` to `start` and from `end` to `to`. */
type Marked = { from: number; start: number; end: number; to: number }

/** The formula under the cursor, or else the next one on the line. */
function formula(state: EditorState, at: number): Marked | undefined {
  const line = state.doc.lineAt(at)
  const near = [...displayFormulas(state, at), formulaAt(state, at), ...inlineFormulas(state, at)]
  return near.find((formula) => formula?.closed && at < formula.to && formula.from <= line.to)
}

function environment(state: EditorState, at: number): Marked | undefined {
  const formula = formulaAt(state, at)
  if (!formula) return
  const { done } = environments(state.sliceDoc(formula.start, formula.end))
  // Inner ones come first.
  const found = done.find(({ from, to }) => formula.start + from <= at && at < formula.start + to)
  if (!found) return
  const [from, start, end, to] = [found.from, found.bodyStart, found.bodyEnd, found.to].map(
    (offset) => formula.start + offset,
  )
  return { from, start, end, to }
}

// Marks on lines of their own keep their lines.
function inside(state: EditorState, { start, end }: Marked) {
  const text = state.sliceDoc(start, end)
  const first = /^[ \t]*\n/.exec(text)?.[0].length ?? 0
  const last = /\n[\s>]*$/.exec(text.slice(first))?.[0].length ?? 0
  return { from: start + first, to: end - last }
}

const objects = { $: formula, e: environment }

/** Add i$ and a$ for formulas, and ie and ae for environments. Returns how to remove them. */
export function addTextObjects() {
  for (const [key, find] of Object.entries(objects))
    for (const scope of ['i', 'a']) {
      const keys = scope + key
      Vim.defineMotion('tex ' + keys, (cm, head) => {
        const { state } = (cm as unknown as { cm6: EditorView }).cm6
        const found = find(state, cm.indexFromPos(head))
        if (!found) return null
        const { from, to } = scope === 'i' ? inside(state, found) : found
        // In visual mode the cursor is on the last character.
        const visual = cm.state.vim?.visualMode
        if (visual && from === to) return null
        return [cm.posFromIndex(from), cm.posFromIndex(visual ? to - 1 : to)]
      })
      Vim.mapCommand(keys, 'motion', 'tex ' + keys, {}, {})
    }
  return () => {
    // Vim wants the context they were added for, which is none.
    for (const key in objects)
      for (const scope of ['i', 'a']) Vim.unmap(scope + key, undefined as unknown as string)
  }
}
