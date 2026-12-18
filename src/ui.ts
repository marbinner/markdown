import {
  createElement,
  type IconNode,
  PanelLeft,
  ChevronUp,
  Rows2,
  ArrowLeftRight,
  AlignCenter,
  UserRound,
  SquarePen,
  NotebookPen,
  Columns2,
  BookOpen,
  Moon,
  Sun,
  Download,
  FilePlus2,
  Upload,
  X,
  Search,
  Copy,
  Keyboard,
  Settings,
  FileText,
  Folder,
  History,
  Trash2,
  FilePenLine,
  FileCode2,
  FileDown,
  Archive,
  HardDrive,
  CloudCheck,
  CloudOff,
  CloudUpload,
  RefreshCw,
  TriangleAlert,
  Check,
  ArrowDownToLine,
  PanelLeftClose,
  FolderOpen,
  ImagePlus,
} from 'lucide'
const icons = {
  PanelLeft,
  ChevronUp,
  Rows2,
  ArrowLeftRight,
  AlignCenter,
  UserRound,
  SquarePen,
  NotebookPen,
  Columns2,
  BookOpen,
  Moon,
  Sun,
  Download,
  FilePlus2,
  Upload,
  X,
  Search,
  Copy,
  Keyboard,
  Settings,
  FileText,
  Folder,
  History,
  Trash2,
  FilePenLine,
  FileCode2,
  FileDown,
  Archive,
  HardDrive,
  CloudCheck,
  CloudOff,
  CloudUpload,
  RefreshCw,
  TriangleAlert,
  Check,
  ArrowDownToLine,
  PanelLeftClose,
  FolderOpen,
  ImagePlus,
} satisfies Record<string, IconNode>
export type Icon = keyof typeof icons
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
export const icon = (name: Icon) => createElement(icons[name], { 'aria-hidden': 'true' })
export function setIcon(button: HTMLElement, name: Icon) {
  button.querySelector('svg')?.remove()
  button.prepend(icon(name))
}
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
dialog.onclick = (e) => {
  if (e.target === dialog && !dialog.matches(':hover')) dialog.close()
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
export type Item = [Icon, string, () => unknown, string?] | null
export function dropdown(button: HTMLElement, items: (Item | false)[]) {
  menu.replaceChildren()
  for (const item of items) {
    if (item === false) continue
    if (!item) {
      menu.append(document.createElement('hr'))
      continue
    }
    const [symbol, label, action, hint] = item
    const el = document.createElement('button')
    el.append(icon(symbol), label)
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
  menu.showPopover()
  const bounds = button.getBoundingClientRect()
  menu.style.left = Math.max(6, Math.min(window.innerWidth - menu.offsetWidth - 8, bounds.left)) + 'px'
  menu.style.top = Math.max(6, bounds.top - menu.offsetHeight - 6) + 'px'
  menu.querySelector('button')?.focus()
}
menu.onkeydown = (e) => {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
  e.preventDefault()
  const buttons = [...menu.querySelectorAll('button')]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  buttons[(index + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length].focus()
}
