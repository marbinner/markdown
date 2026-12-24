import { visibleNotes, type Note } from '../notebook/notebook.ts'

const folder = 'Prompts/'
/** This one says how the agent sorts the stream of thought. It is no command, since it needs other tools. */
export const sortingPath = folder + 'Stream of thought.md'
const slot = /\{\{\s*selection\s*\}\}/gi

export type Prompt = { path: string; command: string; label: string; text: string }

// The first sentence says more than a title that repeats the file name.
function describe(text: string) {
  const lines = text.split('\n').filter((line) => line.replaceAll(slot, '').trim())
  const line = lines.find((line) => !line.startsWith('#')) ?? lines[0] ?? 'Saved prompt'
  return line
    .replaceAll(slot, 'the selection')
    .replace(/^[\s#>*+-]+/, '')
    .trim()
}

/** The command that a note in the Prompts folder adds, named after its file. */
export function commandOf(path: string) {
  if (!path.startsWith(folder) || path === sortingPath) return undefined
  return '/' + path.slice(folder.length, -'.md'.length).toLowerCase().replace(/\s+/g, '-')
}

/** Every note in the Prompts folder that says something. */
export function savedPrompts(notes: ReadonlyMap<string, Note>): Prompt[] {
  return visibleNotes(notes)
    .flatMap(({ path, text }) => {
      const command = commandOf(path)
      return command && text.trim() ? { path, command, label: describe(text), text: text.trim() } : []
    })
    .sort((a, b) => a.command.localeCompare(b.command))
}

/** Put the selected text in a prompt. Without one, `caret` marks the place to type it. */
export function fillPrompt(prompt: string, selection = '') {
  const text = prompt.replaceAll(slot, () => selection)
  const gap = selection ? -1 : prompt.search(slot)
  return { text, missing: gap >= 0, caret: gap < 0 ? text.length : gap }
}
