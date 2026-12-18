import { $, icon } from './ui'
import { saveSettings, settings } from './config'
import type { Note } from './notebook'

export function files(
  list: () => Note[],
  current: () => string,
  select: (path: string) => void,
  focusEditor: () => void,
) {
  const sidebar = $('aside'),
    root = $('#files')
  const buttons = new Map<string, HTMLButtonElement>()
  let active: HTMLButtonElement | undefined
  function highlight() {
    active?.classList.remove('current')
    active = buttons.get(current())
    active?.classList.add('current')
  }
  function draw() {
    if (sidebar.hidden) return
    const notes = list()
    // A selection or save doesn't change the tree. Keep the same controls,
    // including keyboard focus and the user's collapsed folders.
    if (
      notes.length === buttons.size &&
      notes.every((n) => buttons.get(n.path)?.hasAttribute('data-conflict') === !!n.conflict)
    )
      return highlight()
    const collapsed = new Set(
      [...root.querySelectorAll<HTMLDetailsElement>('details:not([open])')].map(
        (group) => group.dataset.path,
      ),
    )
    const top = root.scrollTop
    buttons.clear()
    root.replaceChildren()
    const folders = new Map<string, HTMLElement>()
    notes.sort((a, b) => a.path.localeCompare(b.path))
    for (const { path: name, conflict } of notes) {
      const parts = name.split('/')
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
          group.dataset.path = path
          group.open = !collapsed.has(path)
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
      el.toggleAttribute('data-conflict', !!conflict)
      el.title = name
      el.append(icon(conflict ? 'TriangleAlert' : 'FileText'), label)
      el.onclick = () => select(name)
      buttons.set(name, el)
      parent.append(el)
    }
    if (!notes.length) root.textContent = 'No notes'
    highlight()
    root.scrollTop = top
  }
  function show(on = !!sidebar.hidden, focus = true) {
    if (settings.sidebar !== on) saveSettings({ sidebar: on })
    sidebar.hidden = !on
    $('#sidebar').setAttribute('aria-expanded', String(on))
    if (on) draw()
    if (focus) focusEditor()
  }
  sidebar.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      show(false)
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const buttons = [...root.querySelectorAll<HTMLElement>('button, summary')].filter(
        (el) => el.getClientRects().length,
      )
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      const next = at + (e.key === 'ArrowDown' ? 1 : -1)
      buttons[next]?.focus()
    }
  }
  // Keep the selection and Vim mode intact through pointer toggles too.
  for (const button of [$('#sidebar'), $('#close')]) button.onmousedown = (e) => e.preventDefault()
  $('#sidebar').onclick = () => show()
  $('#close').onclick = () => show(false)
  show(settings.sidebar, false)
  const overlaysEditor = () => !sidebar.hidden && getComputedStyle(sidebar).position === 'absolute'
  return { draw, show, overlaysEditor }
}
