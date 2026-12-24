import type { EditorSnapshot } from '../core/editorContext.ts'
import { lineAt } from '../notebook/links.ts'
import { lineFeeds, visible, type Note } from '../notebook/notebook.ts'
import { listComments } from './comments.ts'
import { editorPrompt } from './context.ts'
import { withoutImages } from './images.ts'
import type { Notebook } from './notebook.ts'
import { commandOf, fillPrompt, savedPrompts, sortingPath } from './prompts.ts'
import { passageAt, type Passage } from './proof.ts'
import proofText from './prompts/Check proof.md?raw'
import feedbackText from './prompts/Feedback.md?raw'

/** Something that the agent reads closely and comments on. The note itself stays as it is. */
export type Check = {
  /** What starts it in chat. */
  command: string
  /** The note that can say how it is done. Without it, the original text counts. */
  path: string
  original: string
  /** What the chat calls it. */
  title: string
  /** How much of the text goes along. */
  longest: number
  passage(text: string, offset: number, selection?: { from: number; to: number }): Passage
}

export const proof: Check = {
  command: '/check-proof',
  path: 'Prompts/Check proof.md',
  original: proofText,
  title: 'Check',
  longest: 24000,
  passage: passageAt,
}
export const feedback: Check = {
  command: '/feedback',
  path: 'Prompts/Feedback.md',
  original: feedbackText,
  title: 'Feedback on',
  longest: 48000,
  passage: (text, _offset, selection) =>
    selection && text.slice(selection.from, selection.to).trim()
      ? { what: 'selection', ...selection }
      : { what: 'note', from: 0, to: text.length },
}
export const checks = [proof, feedback]

/** Which check a message asks for, and what follows the command. */
export function askedCheck(message: string) {
  for (const check of checks) {
    const rest = message.slice(check.command.length)
    if (message.toLowerCase().startsWith(check.command) && !/^[\w-]/.test(rest))
      return { check, remark: rest }
  }
  return undefined
}
/** Whether a note says how the agent checks something. */
export const isCheckNote = (path: string) =>
  path === sortingPath || checks.some(({ command }) => command === commandOf(path))

/** The note that says how a check is done, or where that would be. */
export function checkNote(notes: ReadonlyMap<string, Note>, { command, path, original }: Check) {
  const own = savedPrompts(notes).find((prompt) => prompt.command === command)
  return own ?? { path, text: original }
}

const seen = `The comments on this part so far come next. Deal with them first. Remove the ones that are settled, or that only showed the user where something is, with \`remove_comment\`, change the ones that no longer fit with \`revise_comment\`, and leave the others as they are. A new comment never repeats one that is there or that the user dismissed.`

/** Ask for a check at the cursor. `remark` is what the person adds to that, and `what` tells what is read. */
export function checkPrompt(
  { notes, comments }: Notebook,
  context: EditorSnapshot,
  check: Check,
  remark = '',
) {
  const { path, offset, ranges = [] } = context
  const text = lineFeeds(visible(notes.get(path))?.text ?? '')
  if (!text.trim()) return undefined
  const ends = ranges.flatMap(({ anchor, head }) => [anchor, head])
  const selection = ends.length ? { from: Math.min(...ends), to: Math.max(...ends) } : undefined
  const { what, from, to, statement } = check.passage(text, offset, selection)

  const last = text.slice(0, to).trimEnd().length
  const lines = (from: number, to: number) =>
    [...new Set([lineAt(text, from), lineAt(text, to)])].join('–')
  const where = lines(from, last)
  const part = (name: string, from: number, to: number) => {
    const body = withoutImages(text.slice(from, to))
    const more = body.length > check.longest ? '\n[The rest is left out. Read it in the note.]' : ''
    return `<${name} note="${path}" lines="${lines(from, to)}">\n${body.slice(0, check.longest)}${more}\n</${name}>`
  }
  const passage = [
    statement && part('statement', statement.from, statement.to),
    part(what, from, last),
  ].filter(Boolean)
  const known = comments && listComments(comments, path, text, { from, to })
  if (known) passage.push(seen + '\n\n' + known)

  const { text: prompt } = checkNote(notes, check)
  const slot = /\{\{\s*selection\s*\}\}/i.test(prompt) ? '' : '\n\n{{selection}}'
  const filled = fillPrompt(prompt + slot, passage.join('\n\n')).text
  const place = what === 'note' ? '' : `, line${where.includes('–') ? 's' : ''} ${where}`
  const title = `${check.title} this ${what} · ${path}${place}`
  const input = editorPrompt([title, remark.trim()].filter(Boolean).join('\n'), context, {
    brief: filled,
  })
  return { input, what }
}
