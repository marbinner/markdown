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
  toastTimer = window.setTimeout(() => ($('#toast').textContent = ''), 4300)
}
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const dialog = $<HTMLDialogElement>('dialog')
export const body = $('#body')
dialog.addEventListener('close', () => {
  if (!dialog.open) body.replaceChildren()
})
export function modal(title: string, html = '') {
  $('#title').textContent = title
  body.innerHTML = html
  dialog.showModal()
  body.querySelector<HTMLInputElement>('input:not([type=checkbox])')?.focus()
}
$('.dialog-head button').onclick = () => dialog.close()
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
export function submit(action: (form: FormData) => unknown) {
  const form = $<HTMLFormElement>('dialog form')
  const fault = document.createElement('p')
  fault.className = 'error'
  form.append(fault)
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
    el.append(icon(symbol), label)
    if (pressed !== undefined) el.setAttribute('aria-pressed', String(pressed))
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
  opener = button
  place()
  menu.querySelector('button')?.focus()
}
let opener: HTMLElement | undefined
function place() {
  if (!opener || !menu.matches(':popover-open')) return
  const bounds = opener.getBoundingClientRect()
  menu.style.left = Math.max(6, Math.min(window.innerWidth - menu.offsetWidth - 8, bounds.left)) + 'px'
  menu.style.top = Math.max(6, bounds.top - menu.offsetHeight - 6) + 'px'
}
// The button moves when a phone turns or its keyboard closes.
new ResizeObserver(place).observe($('#app'))
menu.onkeydown = (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    menu.hidePopover()
    $('.cm-content').focus()
    return
  }
  if (e.target instanceof HTMLInputElement || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
  e.preventDefault()
  const buttons = [...menu.querySelectorAll('button')]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  buttons[(index + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length].focus()
}
