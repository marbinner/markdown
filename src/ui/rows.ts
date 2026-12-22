import { folderOf, isFolder } from '../notebook/moves'
import { icon } from './icons'
import { $, type Anchor } from './ui'

/** The path of a row in the sidebar. A folder ends with a slash. */
export const rowPath = (row: HTMLElement) =>
  row.tagName === 'SUMMARY' ? row.parentElement!.dataset.path! : row.title

const rowAt = (target: EventTarget | null) =>
  target instanceof Element ? (target.closest<HTMLElement>('summary, button') ?? undefined) : undefined

type Rows = {
  menu: (row: HTMLElement, anchor: Anchor) => void
  drop: (path: string, folder: string) => void
}

/**
 * What rows do besides opening. A right click, a long press or the button that
 * shows on a row opens its menu, and the mouse can drag it to another folder.
 */
export function rows(sidebar: HTMLElement, list: HTMLElement, { menu, drop }: Rows) {
  // One button moves from row to row, since a notebook can have thousands.
  const more = document.createElement('button')
  more.id = 'row-menu'
  more.hidden = true
  more.tabIndex = -1 // The list has keys for all of this.
  more.append(icon('Ellipsis'))
  sidebar.append(more)
  let marked: HTMLElement | undefined
  function mark(row?: HTMLElement) {
    // The row stays marked while its menu is open.
    if ($('#menu').matches(':popover-open')) return
    marked?.classList.remove('marked')
    marked = row?.isConnected ? row : undefined
    more.hidden = !marked
    if (!marked) return
    marked.classList.add('marked')
    more.setAttribute('aria-label', 'Actions for ' + marked.textContent)
    const { top, right } = marked.getBoundingClientRect()
    const area = sidebar.getBoundingClientRect()
    more.style.top = top - area.top + 'px'
    more.style.left = right - area.left - more.offsetWidth + 'px'
  }
  const focused = () => list.querySelector<HTMLElement>(':focus-visible') ?? undefined
  list.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'mouse' && !e.buttons) mark(rowAt(e.target) ?? focused())
  })
  list.addEventListener('focusin', () => focused() && mark(focused()))
  list.addEventListener('scroll', () => mark(marked))
  sidebar.addEventListener('pointerleave', () => mark(focused()))
  $('#menu').addEventListener('toggle', () => mark(focused()))
  sidebar.addEventListener('focusout', (e) => {
    if (!sidebar.contains(e.relatedTarget as Node)) mark()
  })
  more.onmousedown = (e) => e.preventDefault()
  more.onclick = () => marked && menu(marked, more)

  // The menu closes when a finger or a button that was down before it opened
  // goes up. So wait for that.
  let pressed = false
  let held: (() => void) | undefined
  let timer = 0
  let finished = false // The gesture is over, so its click means nothing.
  function hold(row: HTMLElement, x: number, y: number) {
    mark(row)
    const open = () => menu(row, { getBoundingClientRect: () => new DOMRect(x, y) })
    if (pressed) held = open
    else open()
  }
  list.addEventListener('pointerdown', (e) => {
    const row = rowAt(e.target)
    pressed = true
    finished = false
    held = undefined
    if (!row) return
    if (e.pointerType !== 'mouse') timer = window.setTimeout(() => hold(row, e.clientX, e.clientY), 500)
    else if (e.button === 0) drag(row, e)
  })
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(type, () => {
      clearTimeout(timer)
      pressed = false
      if (!held) return
      setTimeout(held)
      held = undefined
      finished = true
    })
  list.addEventListener('contextmenu', (e) => {
    const row = rowAt(e.target)
    if (!row) return
    e.preventDefault()
    hold(row, e.clientX, e.clientY)
  })
  // Keep the focus in the text when the right button goes down.
  list.addEventListener('mousedown', (e) => e.button && e.preventDefault())
  list.addEventListener(
    'click',
    (e) => {
      // A click without a pointer comes from the keyboard.
      if (!finished || !e.detail) return
      finished = false
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )

  function drag(row: HTMLElement, { clientX: startX, clientY: startY }: PointerEvent) {
    const path = rowPath(row)
    const stop = new AbortController()
    const options = { signal: stop.signal, capture: true }
    let [x, y] = [startX, startY]
    let label: HTMLElement | undefined
    let target: HTMLElement | undefined
    let scrolling = 0

    // Everything in a folder stands for it. The rest of the list is the top level.
    function folderHere() {
      const el = document.elementFromPoint(x, y)
      if (!el || !list.contains(el)) return undefined
      const group = el.closest<HTMLElement>('details') ?? list
      const folder = group.dataset.path ?? ''
      const stays = folder === folderOf(path) || (isFolder(path) && folder.startsWith(path))
      return stays ? undefined : group
    }
    function aim() {
      const next = folderHere()
      if (next === target) return
      target?.classList.remove('target')
      target = next
      target?.classList.add('target')
    }
    function begin() {
      label = document.createElement('div')
      label.id = 'dragged'
      label.append(icon(isFolder(path) ? 'Folder' : 'FileText'), row.textContent!)
      document.body.append(label)
      document.body.classList.add('dragging')
      mark()
      scrolling = window.setInterval(() => {
        const { top, bottom } = list.getBoundingClientRect()
        const before = list.scrollTop
        if (y < top + 32) list.scrollTop -= 10
        else if (y > bottom - 32) list.scrollTop += 10
        if (list.scrollTop !== before) aim()
      }, 20)
    }
    function end(dropped: boolean) {
      stop.abort()
      clearInterval(scrolling)
      if (!label) return
      finished = true
      label.remove()
      document.body.classList.remove('dragging')
      target?.classList.remove('target')
      if (dropped && target) drop(path, target.dataset.path ?? '')
    }
    window.addEventListener(
      'pointermove',
      (e) => {
        if (!e.buttons) return end(false) // The button went up outside the window.
        ;({ clientX: x, clientY: y } = e)
        if (!label && Math.hypot(x - startX, y - startY) < 6) return
        if (!label) begin()
        label!.style.translate = x + 12 + 'px ' + (y + 8) + 'px'
        aim()
      },
      options,
    )
    window.addEventListener('pointerup', () => end(true), options)
    window.addEventListener('pointercancel', () => end(false), options)
    window.addEventListener(
      'keydown',
      (e) => {
        if (!label || e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        end(false)
      },
      options,
    )
  }
  return { mark }
}
