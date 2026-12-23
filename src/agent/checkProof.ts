import type { EditorSnapshot } from '../core/editorContext.ts'
import { endOf } from '../notebook/comments.ts'
import { lineAt } from '../notebook/links.ts'
import { lineFeeds, visible, type Note } from '../notebook/notebook.ts'
import { editorPrompt } from './context.ts'
import { withoutImages } from './images.ts'
import type { Notebook } from './notebook.ts'
import { fillPrompt, savedPrompts } from './prompts.ts'
import { passageAt } from './proof.ts'
import original from './prompts/Check proof.md?raw'

export const checkProof = '/check-proof'
/** What follows the command, or undefined if a message is something else. */
export const checkRemark = (message: string) => /^\/check-proof(?![\w-])(.*)$/is.exec(message)?.[1]

const longest = 24000

/** The note that says how to check a proof. Without it, the original text counts. */
export function proofNote(notes: ReadonlyMap<string, Note>) {
  const own = savedPrompts(notes).find(({ command }) => command === checkProof)
  return own ?? { path: 'Prompts/Check proof.md', text: original }
}

/** Ask for a check of the proof at the cursor. `remark` is what the person adds to that. */
export function proofPrompt({ notes, comments }: Notebook, context: EditorSnapshot, remark = '') {
  const { path, offset, ranges = [] } = context
  const text = lineFeeds(visible(notes.get(path))?.text ?? '')
  if (!text.trim()) return undefined
  const ends = ranges.flatMap(({ anchor, head }) => [anchor, head])
  const selection = ends.length ? { from: Math.min(...ends), to: Math.max(...ends) } : undefined
  const { what, from, to, statement } = passageAt(text, offset, selection)

  const last = text.slice(0, to).trimEnd().length
  const lines = (from: number, to: number) =>
    [...new Set([lineAt(text, from), lineAt(text, to)])].join('–')
  const where = lines(from, last)
  const part = (name: string, from: number, to: number) => {
    const body = withoutImages(text.slice(from, to))
    const more = body.length > longest ? '\n[The rest is left out. Read it in the note.]' : ''
    return `<${name} note="${path}" lines="${lines(from, to)}">\n${body.slice(0, longest)}${more}\n</${name}>`
  }
  const passage = [
    statement && part('statement', statement.from, statement.to),
    part(what, from, last),
  ].filter(Boolean)
  const known = comments?.of(path).filter((comment) => comment.from < to && endOf(comment) > from)
  if (known?.length)
    passage.push(
      'These comments are there already. Do not repeat them:\n' +
        known.map(({ quote, text }) => '- ' + JSON.stringify(quote) + ': ' + text).join('\n'),
    )

  const { text: prompt } = proofNote(notes)
  const slot = /\{\{\s*selection\s*\}\}/i.test(prompt) ? '' : '\n\n{{selection}}'
  const filled = fillPrompt(prompt + slot, passage.join('\n\n')).text
  const shown = {
    selection: 'this selection',
    proof: 'this proof',
    section: 'this section',
    note: 'this note',
  }
  const title = `Check ${shown[what]} · ${path}, line${where.includes('–') ? 's' : ''} ${where}`
  return editorPrompt([title, remark.trim()].filter(Boolean).join('\n'), context, { brief: filled })
}
