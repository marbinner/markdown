const commands = [
  ['/trace', 'Open full trace', 'Ctrl Shift Enter'],
  ['/search', 'Search chat', 'Ctrl F'],
  ['/instructions', 'Agent preferences'],
  ['/usage', 'Tokens and cost'],
  ['/undo', 'Undo last note edits'],
  ['/undo-settings', 'Undo last settings change'],
  ['/compact', 'Summarize history'],
  ['/key', 'Change API key'],
  ['/forget', 'Forget key'],
  ['/clear', 'Clear chat'],
  ['/help', 'Show shortcuts'],
  ['/guide', 'Read the editor guide'],
  ['/context', 'Preview cursor and recent edits'],
  ['/stop', 'Stop agent', 'Ctrl C'],
]

// Keep focus in the composer for both keyboard and pointer navigation.
export function slashMenu(field: HTMLTextAreaElement, execute: () => void) {
  const list = document.createElement('div')
  list.id = 'chat-commands'
  list.role = 'listbox'
  list.setAttribute('aria-label', 'Agent commands')
  list.hidden = true
  field.before(list)
  field.setAttribute('aria-controls', list.id)
  field.setAttribute('aria-autocomplete', 'list')
  let matches: string[][] = []
  let index = 0
  function hide() {
    list.hidden = true
    field.removeAttribute('aria-activedescendant')
  }
  function choose(at: number, run: boolean) {
    field.value = matches[at][0]
    field.dispatchEvent(new Event('input'))
    hide()
    if (run) execute()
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
    const prefix = field.value.toLowerCase()
    if (!prefix.startsWith('/') || document.activeElement !== field) return hide()
    matches = commands.filter(([cmd]) => cmd.startsWith(prefix))
    if (!matches.length) return hide()
    list.replaceChildren()
    for (const [i, [cmd, label, shortcut]] of matches.entries()) {
      const row = document.createElement('button')
      row.type = 'button'
      row.role = 'option'
      row.tabIndex = -1
      row.id = 'chat-command-' + i
      row.title = shortcut ? label + ' · ' + shortcut : label
      const name = document.createElement('code')
      name.textContent = cmd
      row.append(name, label)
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
