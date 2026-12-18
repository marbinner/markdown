import { $, icon } from './ui'
import { fuzzy } from './search'
import { saveSettings, settings } from './config'
import type { Note } from './notebook'

export function files(list: () => Note[], current: () => string, select: (path: string) => void) {
  const sidebar = $('aside'),
    root = $('#files'),
    input = $<HTMLInputElement>('#find input')
  function draw() {
    if (sidebar.hidden) return
    root.replaceChildren()
    const term = input.value.toLowerCase()
    const folders = new Map<string, HTMLElement>()
    const matches = list()
      .map((note) => ({ note, score: fuzzy(note.path, term)?.score }))
      .filter(({ score }) => score !== undefined)
      .sort((a, b) => b.score! - a.score! || a.note.path.localeCompare(b.note.path))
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
  function show(on = !!sidebar.hidden, focus = true) {
    if (settings.sidebar !== on) saveSettings({ sidebar: on })
    sidebar.hidden = !on
    $('#sidebar').setAttribute('aria-expanded', String(on))
    if (on) {
      input.value = ''
      draw()
      if (focus) input.focus()
    } else if (focus) {
      $(document.querySelector('#app[data-layout=preview]') ? '#paper' : '.cm-content').focus()
    }
  }
  input.oninput = draw
  sidebar.onkeydown = (e) => {
    const buttons = [...root.querySelectorAll('button')].filter((el) => el.getClientRects().length)
    if (e.key === 'Enter' && document.activeElement === input) buttons[0]?.click()
    if (e.key === 'Escape') {
      e.preventDefault()
      show(false)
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
  $('#close').onclick = () => show(false)
  show(settings.sidebar, false)
  return { draw, show }
}
