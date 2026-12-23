import { feedback, isCheckNote, proof } from './checks'
import type { Prompt } from './prompts'

type Row = { command: string; label: string; shortcut?: string; prompt?: Prompt }

// The ones that people need most come first.
const commands = [
  ['/model', 'Choose a model'],
  ['/instructions', 'Agent instructions'],
  [feedback.command, 'Feedback on this note'],
  [proof.command, 'Check this proof'],
  ['/undo', 'Undo edits and comments'],
  ['/undo-settings', 'Undo settings'],
  ['/context', 'See what is shared'],
  ['/search', 'Search chat', 'Ctrl F'],
  ['/usage', 'Tokens and cost'],
  ['/image-model', 'Model for images'],
  ['/compact', 'Summarize history'],
  ['/clear', 'Clear chat'],
  ['/key', 'Change API key'],
  ['/forget', 'Forget key'],
  ['/help', 'Keys in chat'],
  ['/guide', 'Editor guide'],
  ['/stop', 'Stop agent', 'Ctrl C'],
  ['/trace', 'Full trace', 'Ctrl Shift Enter'],
].map(([command, label, shortcut]): Row => ({ command, label, shortcut }))

// Keep focus in the composer for both keyboard and pointer navigation.
export function slashMenu(
  field: HTMLTextAreaElement,
  execute: () => void,
  prompts: () => Prompt[],
  fill: (prompt: Prompt) => void,
) {
  const list = document.createElement('div')
  list.id = 'chat-commands'
  list.role = 'listbox'
  list.setAttribute('aria-label', 'Agent commands')
  list.hidden = true
  field.before(list)
  field.setAttribute('aria-controls', list.id)
  field.setAttribute('aria-autocomplete', 'list')
  let matches: Row[] = []
  let index = 0
  function hide() {
    list.hidden = true
    field.removeAttribute('aria-activedescendant')
  }
  function choose(at: number, run: boolean) {
    const { command, prompt } = matches[at]
    field.value = command
    if (prompt) fill(prompt)
    field.dispatchEvent(new Event('input'))
    hide()
    // A saved prompt waits in the message box. Sending it is up to the person.
    if (run && !prompt) execute()
  }
  function move(at: number) {
    list.children[index]?.setAttribute('aria-selected', 'false')
    index = (at + matches.length) % matches.length
    const row = list.children[index]
    row.setAttribute('aria-selected', 'true')
    field.setAttribute('aria-activedescendant', row.id)
    row.scrollIntoView({ block: 'nearest' })
  }
  function show() {
    const prefix = field.value.toLowerCase().replace(/\s+/g, '-')
    if (!prefix.startsWith('/') || document.activeElement !== field) return hide()
    // People name their prompts themselves, so any part of the name will do.
    // Some of them only change what one of the commands below says.
    const saved = prompts().filter(
      ({ command, path }) => command.includes(prefix.slice(1)) && !isCheckNote(path),
    )
    const known = commands.filter(({ command }) => command.startsWith(prefix))
    matches = [
      // A command typed in full always runs, whatever the prompts are called.
      ...known.filter(({ command }) => command === prefix),
      ...saved.map((prompt) => ({ command: prompt.command, label: prompt.label, prompt })),
      ...known.filter(({ command }) => command !== prefix),
    ]
    if (!matches.length) return hide()
    list.replaceChildren()
    for (const [i, { command, label, shortcut, prompt }] of matches.entries()) {
      const row = document.createElement('button')
      row.type = 'button'
      row.role = 'option'
      row.tabIndex = -1
      row.id = 'chat-command-' + i
      if (prompt) row.className = 'saved-prompt'
      row.title = shortcut ? label + ' · ' + shortcut : label
      const name = document.createElement('code')
      name.textContent = command
      const text = document.createElement('span')
      text.textContent = label
      row.append(name, text)
      row.onmousedown = (e) => e.preventDefault()
      row.onclick = () => choose(i, true)
      list.append(row)
    }
    list.hidden = false
    move(0)
  }
  field.addEventListener('input', show)
  field.addEventListener('focus', show)
  field.addEventListener('blur', hide)
  field.addEventListener('keydown', (e) => {
    if (list.hidden || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
    const key = e.key
    if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(key)) return
    e.preventDefault()
    e.stopPropagation()
    if (key === 'Escape') hide()
    else if (key === 'Tab' || key === 'Enter') choose(index, key === 'Enter')
    else move(index + (key === 'ArrowDown' ? 1 : -1))
  })
  return hide
}
