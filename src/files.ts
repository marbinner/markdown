import { $, icon } from './ui'
import type { Note } from './notebook'

function score(path: string, term: string) {
  let pos = -1,
    cost = 0
  for (const letter of term) {
    const i = path.indexOf(letter, pos + 1)
    if (i < 0) return Infinity
    cost += i - pos - 1
    pos = i
  }
  return cost
}
export function files(list: () => Note[], current: () => string, select: (path: string) => void) {
  const sidebar = $('aside'),
    root = $('#files'),
    input = $<HTMLInputElement>('#find input')
  let global = false
  function draw() {
    if (sidebar.hidden) return
    root.replaceChildren()
    const term = input.value.toLowerCase()
    const folders = new Map<string, HTMLElement>()
    const matches = list()
      .map((note) => ({ note, cost: score(note.path.toLowerCase(), term) }))
      .filter(({ note, cost }) => (global ? note.text.toLowerCase().includes(term) : isFinite(cost)))
      .sort((a, b) => a.cost - b.cost || a.note.path.localeCompare(b.note.path))
    for (const { note } of matches) {
      const parts = note.path.split('/')
      const file = parts.pop()!
      let parent = root,
        path = ''
      for (const part of term ? [] : parts) {
        path += part + '/'
        if (!folders.has(path)) {
          const group = document.createElement('details'),
            summary = document.createElement('summary'),
            label = document.createElement('span')
          label.textContent = part
          group.open = true
          summary.append(icon('Folder'), label)
          const children = document.createElement('div')
          group.append(summary, children)
          parent.append(group)
          folders.set(path, children)
        }
        parent = folders.get(path)!
      }
      const el = document.createElement('button')
      const label = document.createElement('span')
      label.textContent = term ? note.path : file
      el.className = note.path === current() ? 'current' : ''
      el.title = note.path
      el.append(icon(note.conflict ? 'TriangleAlert' : 'FileText'), label)
      el.onclick = () => {
        if (window.innerWidth <= 1100) show(false)
        select(note.path)
      }
      parent.append(el)
    }
    if (!matches.length) root.textContent = 'No matching notes'
  }
  function show(on = sidebar.hidden, search = false) {
    sidebar.hidden = !on
    $('#sidebar').setAttribute('aria-expanded', String(on))
    if (on) {
      global = search
      input.value = ''
      input.placeholder = global ? 'Search note contents' : 'Find notes'
      draw()
      input.focus()
    }
  }
  input.oninput = draw
  sidebar.onkeydown = (e) => {
    const buttons = [...root.querySelectorAll('button')]
    if (e.key === 'Enter' && document.activeElement === input) buttons[0]?.click()
    if (e.key === 'Escape') {
      show(false)
      $('.cm-content').focus()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = at + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0) input.focus()
      else buttons[next]?.focus()
    }
  }
  $('#sidebar').onclick = () => show()
  $('#close').onclick = () => {
    show(false)
    $('.cm-content').focus()
  }
  return { draw, show }
}
