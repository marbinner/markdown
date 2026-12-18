import { $, icon } from './ui'
import { saveSettings, settings } from './config'
import type { documentOutline } from './outline'
import type { Settings } from './settings'
import type { Note } from './notebook'

export function files(
  list: () => Note[],
  current: () => string,
  select: (path: string) => void,
  focusEditor: () => void,
  outline: ReturnType<typeof documentOutline>,
) {
  const sidebar = $('aside'),
    root = $('#files')
  function draw() {
    if (sidebar.hidden || root.hidden) return
    root.replaceChildren()
    const folders = new Map<string, HTMLElement>()
    const notes = list().sort((a, b) => a.path.localeCompare(b.path))
    for (const note of notes) {
      const parts = note.path.split('/')
      const file = parts.pop()!
      let parent = root,
        path = ''
      for (const part of parts) {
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
      label.textContent = file
      el.className = note.path === current() ? 'current' : ''
      el.title = note.path
      el.append(icon(note.conflict ? 'TriangleAlert' : 'FileText'), label)
      el.onclick = () => select(note.path)
      parent.append(el)
    }
    if (!notes.length) root.textContent = 'No notes'
  }
  type View = Settings['sidebarView']
  function show(view: View | false, focus = true) {
    if (settings.sidebar !== !!view || (view && settings.sidebarView !== view))
      saveSettings({ sidebar: !!view, sidebarView: view || settings.sidebarView })
    sidebar.hidden = !view
    root.hidden = view !== 'files'
    $('#new').hidden = $('#import').hidden = root.hidden
    $('#notes-view').setAttribute('aria-pressed', String(view === 'files'))
    $('#outline-view').setAttribute('aria-pressed', String(view === 'outline'))
    $('#sidebar').setAttribute('aria-expanded', String(view === 'files'))
    outline.show(view === 'outline')
    if (view === 'files') draw()
    if (focus) focusEditor()
  }
  function toggle(view: View) {
    show(settings.sidebar && settings.sidebarView === view ? false : view)
  }
  function restore() {
    show(settings.sidebar && settings.sidebarView, false)
  }
  sidebar.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      show(false)
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const buttons = [
        ...sidebar.querySelectorAll<HTMLElement>(
          '#files button, #files summary, #outline .section-link',
        ),
      ].filter((el) => el.getClientRects().length)
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      const next = at + (e.key === 'ArrowDown' ? 1 : -1)
      buttons[next]?.focus()
    }
  }
  // Keep the selection and Vim mode intact through pointer toggles too.
  for (const button of [$('#sidebar'), $('#close')]) button.onmousedown = (e) => e.preventDefault()
  $('#sidebar').onclick = () => toggle('files')
  $('#notes-view').onclick = () => show('files')
  $('#outline-view').onclick = () => show('outline')
  $('#close').onclick = () => show(false)
  restore()
  const overlaysEditor = () => !sidebar.hidden && getComputedStyle(sidebar).position === 'absolute'
  return { draw, show, toggle, restore, overlaysEditor }
}
