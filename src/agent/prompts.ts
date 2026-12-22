import { visibleNotes, type Note } from '../notebook/notebook.ts'

const folder = 'Prompts/'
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

/** Every note in the Prompts folder, as a command named after its file. */
export function savedPrompts(notes: ReadonlyMap<string, Note>): Prompt[] {
  return visibleNotes(notes)
    .filter(({ path, text }) => path.startsWith(folder) && text.trim())
    .map(({ path, text }) => ({
      path,
      command: '/' + path.slice(folder.length, -'.md'.length).toLowerCase().replace(/\s+/g, '-'),
      label: describe(text),
      text: text.trim(),
    }))
    .sort((a, b) => a.command.localeCompare(b.command))
}

/** Put the selected text in a prompt. Without one, `caret` marks the place to type it. */
export function fillPrompt(prompt: string, selection = '') {
  const text = prompt.replaceAll(slot, () => selection)
  const gap = selection ? -1 : prompt.search(slot)
  return { text, missing: gap >= 0, caret: gap < 0 ? text.length : gap }
}
