import { icon, type Icon } from './icons'

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  const svg = icon(el.dataset.icon as Icon)
  if (el.tagName === 'I') el.replaceWith(svg)
  else el.prepend(svg)
}

let toastTimer = 0
export function notify(message: string) {
  clearTimeout(toastTimer)
  $('#toast').textContent = message
  // Leave enough time to read a long message.
  const time = Math.max(4300, message.length * 70)
  toastTimer = window.setTimeout(() => ($('#toast').textContent = ''), time)
}
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const dateTime = (time: number | string) =>
  new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export const dialog = $<HTMLDialogElement>('dialog')
export const body = $('#body')
dialog.addEventListener('close', () => {
  if (!dialog.open) body.replaceChildren()
})
export function modal(title: string, html = '') {
  $('#title').textContent = title
  body.innerHTML = html
  dialog.showModal()
  const first = '[autofocus], input:not([type=checkbox])'
  body.querySelector<HTMLElement>(first)?.focus()
}
/** The last row of a dialog that asks for something. */
export const actions = (label: string, look = 'accent') => `<div class="actions">
  <button type="button" class="outline" data-close${look === 'danger' ? ' autofocus' : ''}>Cancel</button>
  <button type="submit" class="${look}">${label}</button>
</div>`
/** Something to choose in a dialog, with a few words about it below its name. */
export function item(name: string, about: string, choose: () => unknown) {
  const button = document.createElement('button')
  const small = document.createElement('small')
  button.className = 'item'
  small.textContent = about
  button.append(name, small)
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
  const row = form.querySelector('.actions')
  if (row) row.before(fault)
  else form.append(fault)
  form.onsubmit = async (e) => {
    e.preventDefault()
    const button = form.querySelector('button[type=submit]')!
    button.setAttribute('disabled', '')
    try {
      await action(new FormData(form))
      if (body.contains(form)) dialog.close()
    } catch (e) {
      fault.textContent = message(e)
    } finally {
      button.removeAttribute('disabled')
    }
  }
}
const menu = $('#menu')
export type Item =
  [icon: Icon, label: string, action: () => unknown, hint?: string, pressed?: boolean] | null
export function dropdown(button: HTMLElement, items: (Item | false)[], controls?: HTMLElement) {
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
    if (hint) {
      const k = document.createElement('small')
      k.textContent = hint
      el.append(k)
    }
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
  menu.showPopover()
  const bounds = button.getBoundingClientRect()
  menu.style.left = Math.max(6, Math.min(window.innerWidth - menu.offsetWidth - 8, bounds.left)) + 'px'
  menu.style.top = Math.max(6, bounds.top - menu.offsetHeight - 6) + 'px'
  menu.querySelector('button')?.focus()
}
menu.onkeydown = (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    menu.hidePopover()
    $('.cm-content').focus()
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
