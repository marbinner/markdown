import { icon } from './icons'
import { $ } from './ui'
import { saveSettings, settings } from '../core/config'
import type { Note } from '../notebook/notebook'

// Folders come before notes. Numbers sort by value, so Week 2 is before Week 10.
// The extension does not count, so Limits is before Limits of sets.
const { compare } = new Intl.Collator(undefined, { numeric: true })
const stem = (part: string) => part.replace(/\.md$/i, '')
function treeOrder(a: string[], b: string[]) {
  const i = a.findIndex((part, i) => part !== b[i])
  if (i < 0) return a.length - b.length
  return Number(i === a.length - 1) - Number(i === b.length - 1) || compare(stem(a[i]), stem(b[i]))
}

// This browser remembers the folders that were opened or closed. Others start
// open, except in a large notebook, where that makes a very long list.
const storageKey = 'folio:' + import.meta.env.BASE_URL + 'folders'
const manyNotes = 60
function savedFolders(): Record<string, boolean> {
  try {
    return { ...JSON.parse(localStorage.getItem(storageKey) ?? '{}') }
  } catch {
    return {}
  }
}

export function files(
  list: () => Note[],
  current: () => string,
  select: (path: string) => void,
  focusEditor: () => void,
) {
  const sidebar = $('aside'),
    root = $('#files')
  const buttons = new Map<string, HTMLButtonElement>()
  const open = savedFolders()
  let active: HTMLButtonElement | undefined
  let shown = settings.sidebar ? current() : ''

  function setOpen(folder: HTMLDetailsElement, on: boolean) {
    const path = folder.dataset.path!
    folder.open = on
    if (open[path] === on) return
    open[path] = on
    try {
      localStorage.setItem(storageKey, JSON.stringify(open))
    } catch {
      // The folders stay as they are until the page is closed.
    }
  }
  function scrollToCurrent() {
    if (!active) return
    const row = active.getBoundingClientRect()
    const area = root.getBoundingClientRect()
    if (row.top < area.top || row.bottom > area.bottom) active.scrollIntoView({ block: 'center' })
  }
  function highlight() {
    active?.classList.remove('current')
    active?.removeAttribute('aria-current')
    active = buttons.get(current())
    active?.classList.add('current')
    active?.setAttribute('aria-current', 'page')
    // Show where a newly opened note is. A folder closed after that stays closed.
    if (shown === current()) return
    shown = current()
    for (let el = active?.closest('details'); el; el = el.parentElement?.closest('details'))
      setOpen(el, true)
    scrollToCurrent()
  }
  function draw() {
    if (sidebar.hidden) return
    const notes = list()
    // A selection or save doesn't change the tree. Keep the same controls,
    // including keyboard focus.
    if (
      notes.length === buttons.size &&
      notes.every((n) => buttons.get(n.path)?.hasAttribute('data-conflict') === !!n.conflict)
    )
      return highlight()
    const top = root.scrollTop
    const focused =
      root.contains(document.activeElement) && (document.activeElement as HTMLElement).title
    buttons.clear()
    root.replaceChildren()
    const folders = new Map<string, HTMLElement>()
    const tree = notes.map(({ path, conflict }) => ({ path, conflict, parts: path.split('/') }))
    tree.sort((a, b) => treeOrder(a.parts, b.parts))
    for (const { path: name, conflict, parts } of tree) {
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
          group.open = open[path] ?? (notes.length <= manyNotes || current().startsWith(path))
          summary.title = path.slice(0, -1)
          summary.onclick = (e) => {
            e.preventDefault()
            setOpen(group, !group.open)
          }
          summary.append(icon('Folder'), icon('FolderOpen'), label)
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
    root.scrollTop = top
    if (focused)
      root.querySelector<HTMLElement>(`[title="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
    highlight()
  }
  function show(on = !!sidebar.hidden, focus = true) {
    if (settings.sidebar !== on) saveSettings({ sidebar: on })
    const opening = on && sidebar.hidden
    sidebar.hidden = !on
    $('#sidebar').setAttribute('aria-expanded', String(on))
    if (on) draw()
    if (opening) scrollToCurrent()
    if (focus) focusEditor()
  }

  function navigate(key: string) {
    const rows = [...root.querySelectorAll<HTMLElement>('button, summary')].filter(
      (el) => !el.closest('details:not([open]) > div'),
    )
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const row = rows[at]
    const folder =
      row instanceof HTMLButtonElement ? undefined : (row?.parentElement as HTMLDetailsElement)
    if (key === 'ArrowDown') rows[at + 1]?.focus()
    else if (key === 'ArrowUp') rows[at - 1]?.focus()
    else if (key === 'Home') rows[0]?.focus()
    else if (key === 'End') rows.at(-1)?.focus()
    else if (key === 'ArrowRight' && folder) {
      if (folder.open) rows[at + 1]?.focus()
      else setOpen(folder, true)
    } else if (key === 'ArrowLeft') {
      if (folder?.open) setOpen(folder, false)
      else (folder ?? row)?.parentElement?.closest('details')?.querySelector('summary')?.focus()
    } else return false
    return true
  }
  const vimKeys: Record<string, string> = {
    h: 'ArrowLeft',
    j: 'ArrowDown',
    k: 'ArrowUp',
    l: 'ArrowRight',
  }
  sidebar.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'Escape') show(false)
    else if (!navigate((settings.vim && vimKeys[e.key]) || e.key)) return
    e.preventDefault()
  }
  // Keep the selection and Vim mode intact through pointer toggles too.
  $('#sidebar').onmousedown = (e) => e.preventDefault()
  $('#sidebar').onclick = () => show()
  show(settings.sidebar, false)
  const overlaysEditor = () => !sidebar.hidden && getComputedStyle(sidebar).position === 'absolute'
  return { draw, show, overlaysEditor }
}
