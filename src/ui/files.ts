import { icon } from './icons'
import { rowPath, rows } from './rows'
import { $, type Anchor } from './ui'
import { fingers } from './viewport'
import { saveSettings, settings } from '../core/config'
import { folderOf, type Moves } from '../notebook/moves'
import type { Note } from '../notebook/notebook'
import { isArchive } from '../notebook/stream'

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

/** What a note or a folder offers. `resume` goes back to its row when a dialog closes. */
type Actions = {
  menu: (path: string, anchor: Anchor, resume?: () => void) => void
  rename: (path: string, resume?: () => void) => void
  remove: (path: string, resume?: () => void) => void
  newNote: (path: string) => void
  drop: (path: string, folder: string) => void
}

export function files(
  list: () => Note[],
  current: () => string,
  select: (path: string) => void,
  focusEditor: () => void,
  actions: Actions,
) {
  const sidebar = $('aside'),
    root = $('#files')
  const buttons = new Map<string, HTMLButtonElement>()
  const open = savedFolders()
  let active: HTMLButtonElement | undefined
  let shown = settings.sidebar ? current() : ''
  const visibleRows = () =>
    [...root.querySelectorAll<HTMLElement>('button, summary')].filter(
      (el) => !el.closest('details:not([open]) > div'),
    )
  const focusedRow = () => document.activeElement!.closest<HTMLElement>('#files :is(button, summary)')
  // The row to go back to, by its path or else its place in the list.
  let place = { path: '', at: 0 }
  function resume(preventScroll = false) {
    const rows = visibleRows()
    const row =
      rows.find((row) => rowPath(row) === place.path) ?? rows[Math.min(place.at, rows.length - 1)]
    if (row) row.focus({ preventScroll })
    else focusEditor()
  }
  // Only for those who came from the list. Others go back to the text.
  function back() {
    const row = focusedRow()
    if (!row) return undefined
    place = { path: rowPath(row), at: visibleRows().indexOf(row) }
    return resume
  }
  const { mark } = rows(sidebar, root, {
    menu: (row, anchor) => actions.menu(rowPath(row), anchor, back()),
    drop(path, folder) {
      focusEditor()
      actions.drop(path, folder)
    },
  })

  function saveOpen() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(open))
    } catch {
      // The folders stay as they are until the page is closed.
    }
  }
  function setOpen(folder: HTMLDetailsElement, on: boolean) {
    const path = folder.dataset.path!
    folder.open = on
    if (open[path] === on) return
    open[path] = on
    saveOpen()
  }
  // Notes moved. New folders are open or closed like those the notes came from.
  function follow(moves: Moves) {
    const arrived = new Set(moves.values())
    const old = new Set<string>()
    for (const { path } of list())
      if (!arrived.has(path)) for (let at = folderOf(path); at; at = folderOf(at)) old.add(at)
    const name = (folder: string) => folder.slice(folderOf(folder).length)
    for (const [from, to] of moves) {
      if (from === place.path) place.path = to
      for (let a = folderOf(from), b = folderOf(to); a && b; a = folderOf(a), b = folderOf(b)) {
        if (a === place.path) place.path = b
        if (a in open && !old.has(b)) open[b] = open[a]
        if (name(a) !== name(b)) break // This is the folder that got a new name.
      }
    }
    saveOpen()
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
    const refocus = back()
    buttons.clear()
    root.replaceChildren()
    mark()
    const folders = new Map<string, HTMLElement>()
    // The archive of the stream grows by itself, and has a window of its own.
    const few = notes.filter(({ path }) => !isArchive(path)).length <= manyNotes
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
          group.open = open[path] ?? ((few && !isArchive(path)) || current().startsWith(path))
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
    refocus?.(true)
    highlight()
  }
  function show(on = !!sidebar.hidden, focus = true) {
    if (settings.sidebar !== on) saveSettings({ sidebar: on })
    const opening = on && sidebar.hidden
    sidebar.hidden = !on
    $('#sidebar').setAttribute('aria-expanded', String(on))
    if (on) draw()
    if (opening) scrollToCurrent()
    if (!focus) return
    // The list needs the room that an on-screen keyboard takes.
    if (opening && fingers()) (document.activeElement as HTMLElement | null)?.blur()
    else focusEditor()
  }

  /** Move the keyboard to the open note in the list, or to the closed folder it is in. */
  function enter() {
    if (sidebar.hidden) return false
    const rows = visibleRows()
    const row = rows.findLast((row) => current().startsWith(rowPath(row))) ?? rows[0]
    row?.focus()
    return !!row
  }
  function navigate(key: string) {
    const rows = visibleRows()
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
    } else return !!row && act(key, row)
    return true
  }
  function act(key: string, row: HTMLElement) {
    const path = rowPath(row)
    if (key === 'F2') actions.rename(path, back())
    else if (key === 'Delete' || key === 'Backspace') actions.remove(path, back())
    else if (key === 'Insert') actions.newNote(path)
    else if (key === 'ContextMenu') actions.menu(path, row, back())
    else return false
    return true
  }
  const vimKeys: Record<string, string> = {
    h: 'ArrowLeft',
    j: 'ArrowDown',
    k: 'ArrowUp',
    l: 'ArrowRight',
    r: 'F2',
    d: 'Delete',
    n: 'Insert',
    m: 'ContextMenu',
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
  return { draw, show, enter, follow, overlaysEditor }
}
