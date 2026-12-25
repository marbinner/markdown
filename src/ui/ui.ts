import { explain, isBug, logProblem } from '../core/problems'
import { icon, type Icon } from './icons'

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  const svg = icon(el.dataset.icon as Icon)
  if (el.tagName === 'I') el.replaceWith(svg)
  else el.prepend(svg)
}

const toast = $('#toast')
let toastTimer = 0
function hideToast() {
  const focused = toast.contains(document.activeElement)
  toast.replaceChildren()
  // The focus would go away with the button, and no key would do anything.
  if (focused) $('.cm-content').focus()
}
/** Someone who has moved to the button with the keyboard is about to press it. */
function expire() {
  if (toast.contains(document.activeElement)) toastTimer = window.setTimeout(expire, 1000)
  // A window hides the message, so it waits until someone can press its button.
  else if (dialog.open && toast.querySelector('button'))
    dialog.addEventListener('close', stay, { once: true })
  else hideToast()
}
function stay() {
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(expire, 8000)
}
type Action = {
  label: string
  hint?: string
  run: () => unknown
  /** The message stays, since its other buttons are still of use. */
  keep?: boolean
}
/** Show a message. An action such as Undo gets a button, and more time to press it. */
export function notify(message: string, ...actions: (Action | undefined)[]) {
  clearTimeout(toastTimer)
  hideToast()
  toast.append(message)
  for (const action of actions) {
    if (!action) continue
    const button = document.createElement('button')
    button.textContent = action.label
    if (action.hint) button.append(small(action.hint))
    // Leave the cursor where it is.
    button.onmousedown = (e) => e.preventDefault()
    button.onclick = () => {
      if (!action.keep) hideToast()
      // A window gives the focus back to the button, where Vim's keys do nothing.
      else if (toast.contains(document.activeElement)) $('.cm-content').focus()
      action.run()
    }
    toast.append(button)
  }
  // Leave enough time to read a long message.
  const time = toast.querySelector('button') ? 12000 : 4300
  toastTimer = window.setTimeout(expire, Math.max(time, message.length * 70))
}
/** Take away whatever message there is, since something new begins. */
export function clearMessage() {
  clearTimeout(toastTimer)
  hideToast()
}
/** Take a message away that is no longer true, unless another one has come since. */
export function withdraw(message: string) {
  if (toast.firstChild?.textContent === message) hideToast()
}
/** A message with a button is still of use, so this one goes below it. */
export function alsoNotify(message: string) {
  if (!toast.querySelector('button')) return notify(message)
  toast.querySelector('p')?.remove()
  const more = document.createElement('p')
  more.textContent = message
  toast.append(more)
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(expire, 12000)
}
function small(text: string) {
  const el = document.createElement('small')
  el.textContent = text
  return el
}
/** What to tell people about an error. A mistake in the code goes into the problem report. */
export function message(e: unknown) {
  if (isBug(e)) logProblem('Shown in a message', e)
  return explain(e)
}
export const dateTime = (time: number | string) =>
  new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
/** How long ago something was, in words. */
export function ago(time: number) {
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000))
  if (seconds < 60) return 'just now'
  const [size, unit] =
    seconds < 3600
      ? ([60, 'minute'] as const)
      : seconds < 86400
        ? ([3600, 'hour'] as const)
        : ([86400, 'day'] as const)
  return new Intl.RelativeTimeFormat('en').format(-Math.floor(seconds / size), unit)
}
/** Such as “1 note” or “12 notes”. */
export const count = (number: number, thing: string) => `${number} ${thing}${number === 1 ? '' : 's'}`

export const dialog = $<HTMLDialogElement>('dialog')
export const body = $('#body')
dialog.addEventListener('close', () => {
  if (!dialog.open) body.replaceChildren()
})
export function modal(title: string, html = '') {
  const heading = $('#title')
  // The next step of a dialog that is open already. Whoever listens to the page hears its title.
  const next = dialog.open
  heading.textContent = title
  body.innerHTML = html
  dialog.showModal()
  const first = body.querySelector<HTMLElement>('[autofocus], input:not([type=checkbox])')
  if (first) first.focus()
  else if (next) heading.focus()
}
/** The last row of a dialog that asks for something. */
export const actions = (label: string, look = 'accent') => `<div class="actions">
  <button type="button" class="outline" data-close${look === 'danger' ? ' autofocus' : ''}>Cancel</button>
  <button type="submit" class="${look}">${label}</button>
</div>`
/** Something to choose in a dialog, with a few words about it below its name. */
export function item(name: string, about: string, choose: () => unknown) {
  const button = document.createElement('button')
  button.className = 'item'
  button.append(name, small(about))
  button.onclick = choose
  return button
}
// A click beside the dialog closes it, but not the end of a selection that
// began inside.
let pressedOutside = false
function outside({ target, clientX: x, clientY: y }: MouseEvent) {
  const { left, right, top, bottom } = dialog.getBoundingClientRect()
  return target === dialog && (x < left || x > right || y < top || y > bottom)
}
dialog.onmousedown = (e) => {
  pressedOutside = outside(e)
}
dialog.onclick = (e) => {
  if (pressedOutside && outside(e)) dialog.close()
  pressedOutside = false
}
// Apart from the one above, which a notebook that cannot open turns off.
dialog.addEventListener('click', ({ target }) => {
  if (target instanceof Element && target.closest('[data-close]')) dialog.close()
})
export function submit(action: (form: FormData) => unknown) {
  const form = $<HTMLFormElement>('dialog form')
  const fault = document.createElement('p')
  fault.className = 'error'
  fault.setAttribute('role', 'alert')
  const row = form.querySelector('.actions')
  if (row) row.before(fault)
  else form.append(fault)
  form.onsubmit = async (e) => {
    e.preventDefault()
    const button = form.querySelector<HTMLElement>('button[type=submit]')!
    const place = document.activeElement as HTMLElement | null
    button.setAttribute('disabled', '')
    try {
      await action(new FormData(form))
      if (body.contains(form)) dialog.close()
    } catch (e) {
      fault.textContent = message(e)
    } finally {
      button.removeAttribute('disabled')
      if (body.contains(form) && document.activeElement === document.body) place?.focus()
    }
  }
}
const menu = $('#menu')
export type Item =
  [icon: Icon, label: string, action: () => unknown, hint?: string, pressed?: boolean] | null
/** Something on the page that a menu opens next to, or just a point. */
export type Anchor = Pick<HTMLElement, 'getBoundingClientRect'>
export function dropdown(anchor: Anchor, items: (Item | false)[], controls?: HTMLElement) {
  menu.replaceChildren()
  for (const item of items) {
    if (item === false) continue
    if (!item) {
      menu.append(document.createElement('hr'))
      continue
    }
    const [symbol, label, action, hint, pressed] = item
    const el = document.createElement('button')
    const name = document.createElement('span')
    name.textContent = label
    el.append(icon(symbol), name)
    if (pressed !== undefined) el.setAttribute('aria-pressed', String(pressed))
    if (pressed) {
      const check = icon('Check')
      check.classList.add('check')
      el.append(check)
    }
    if (hint) el.append(small(hint))
    el.onclick = async () => {
      menu.hidePopover()
      try {
        await action()
      } catch (e) {
        notify(message(e))
      }
    }
    menu.append(el)
  }
  if (controls) menu.append(controls)
  // A dialog that is open keeps everything outside of it from working.
  const home = dialog.open ? dialog : document.body
  if (menu.parentElement !== home) home.append(menu)
  menu.showPopover()
  opener = anchor
  place()
  menu.querySelector('button')?.focus()
}
let opener: Anchor | undefined
function place() {
  if (!opener || !menu.matches(':popover-open')) return
  const { left, top, bottom } = opener.getBoundingClientRect()
  const { offsetWidth, offsetHeight } = menu
  // Open towards the middle of the window.
  const y = top > window.innerHeight / 2 ? top - offsetHeight - 6 : bottom + 6
  const inside = (at: number, room: number) => Math.max(6, Math.min(room - 8, at)) + 'px'
  menu.style.left = inside(left, window.innerWidth - offsetWidth)
  menu.style.top = inside(y, window.innerHeight - offsetHeight)
}
// The button moves when a phone turns or its keyboard closes.
new ResizeObserver(place).observe($('#app'))
// Windows sends this when the menu key goes up, after the menu has opened.
menu.oncontextmenu = (e) => e.preventDefault()
menu.onkeydown = (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    menu.hidePopover()
    // The browser goes back to where the menu was opened. Stay there in the sidebar.
    if (!dialog.open && !$('aside').contains(document.activeElement)) $('.cm-content').focus()
    return
  }
  if (e.key === 'Tab') {
    // Past either end the menu closes, and the focus goes on from where it was before.
    const stops = [...menu.querySelectorAll('button, input')]
    if (e.target === stops.at(e.shiftKey ? 0 : -1)) menu.hidePopover()
    return
  }
  if (e.target instanceof HTMLInputElement) return
  const buttons = [...menu.querySelectorAll('button')]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 }[e.key]
  if (next === undefined) return
  e.preventDefault()
  buttons.at(next % buttons.length)?.focus()
}
