import { EditorView } from '@codemirror/view'
import { liveMode } from './live'
import { saveSettings, settings } from './config'
import type { Command, Settings } from './settings'
import { $, dropdown, notify, setIcon } from './ui'

const system = matchMedia('(prefers-color-scheme: dark)')
export function appearance() {
  const root = document.documentElement
  const dark = settings.theme === 'system' ? system.matches : settings.theme === 'dark'
  root.dataset.theme = dark ? 'dark' : 'light'
  root.style.setProperty('--size', settings.fontSize + 'px')
  root.style.setProperty('--measure', settings.editorWidth + 'px')
}
system.onchange = appearance

export const hint = (name: Command) =>
  settings.vim && settings.keys[name] ? 'Space ' + settings.keys[name] : undefined

export function workspace(view: EditorView, reveal: () => Promise<void>) {
  const app = $('#app')
  const divider = $('#resize')
  const panes = $('.panes')
  const small = matchMedia('(max-width: 740px)')
  const layoutButton = $('#layout')
  let writing: 'editor' | 'live' = 'live'
  let previousDock: 'split' | 'stack' = 'stack'
  function focus() {
    if (settings.preview) $('#paper').focus()
    else view.focus()
  }
  function size(value: number) {
    app.style.setProperty('--split', value + '%')
    divider.setAttribute('aria-valuenow', String(value))
    divider.setAttribute('aria-valuetext', value + '% editor')
    view.requestMeasure()
  }
  const icons = {
    live: 'NotebookPen',
    editor: 'SquarePen',
    split: 'Columns2',
    stack: 'Rows2',
    preview: 'BookOpen',
  } as const
  function update() {
    if (settings.layout === 'editor' || settings.layout === 'live') writing = settings.layout
    else previousDock = settings.layout
    const before = app.dataset.layout
    const layout = settings.preview
      ? 'preview'
      : small.matches && settings.layout === 'split'
        ? 'stack'
        : settings.layout
    app.dataset.layout = layout
    app.dataset.side = settings.previewSide
    app.dataset.align = settings.alignment
    divider.setAttribute('aria-orientation', layout === 'stack' ? 'horizontal' : 'vertical')
    size(layout === 'stack' ? settings.stackPercent : settings.splitPercent)
    setIcon(layoutButton, icons[layout])
    if (before !== layout) {
      const toggle = liveMode.of(layout === 'live')
      const center = before && layout !== 'preview' && (before === 'live' || layout === 'live')
      view.dispatch({
        effects: center
          ? [toggle, EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' })]
          : toggle,
      })
      if (layout !== 'editor' && layout !== 'live') requestAnimationFrame(() => void reveal())
    }
  }
  function change(patch: Partial<Settings>) {
    saveSettings(patch)
    update()
    focus()
  }
  function layout(layout: Settings['layout']) {
    change({ layout, preview: false })
  }
  function command(name: string) {
    switch (name) {
      case 'resize':
        if (settings.preview || settings.layout === writing) layout('stack')
        divider.focus()
        notify('Resize with arrow keys · Esc to finish')
        break
      case 'preview':
        change({ preview: !settings.preview })
        break
      case 'live':
        layout(!settings.preview && settings.layout === 'live' ? 'editor' : 'live')
        break
      case 'source':
        layout('editor')
        break
      case 'zen':
        layout(settings.layout === writing && !settings.preview ? previousDock : writing)
        break
      case 'stack':
      case 'split':
        layout(!settings.preview && settings.layout === name ? writing : name)
        break
      case 'flip':
        change({
          layout: 'split',
          preview: false,
          previewSide: settings.previewSide === 'right' ? 'left' : 'right',
        })
        break
      case 'position': {
        const positions = ['left', 'center', 'right'] as const
        command(positions[(positions.indexOf(settings.alignment) + 1) % 3])
        break
      }
      case 'left':
      case 'center':
      case 'right':
        if (settings.layout === 'split' && name === 'center') {
          change({ alignment: name, preview: false, layout: 'stack' })
        } else if (settings.layout === 'split') {
          change({ alignment: name, preview: false, previewSide: name === 'left' ? 'right' : 'left' })
        } else change({ alignment: name, preview: false })
        notify('Editor aligned ' + name)
        break
      case 'wider':
      case 'narrower':
        change({
          editorWidth: Math.max(
            320,
            Math.min(3200, settings.editorWidth + (name === 'wider' ? 80 : -80)),
          ),
        })
        notify('Editor width · ' + settings.editorWidth + ' px')
        break
      default:
        return false
    }
    return true
  }
  layoutButton.onclick = () =>
    dropdown(layoutButton, [
      ['NotebookPen', 'Live preview', () => layout('live'), hint('live')],
      ['SquarePen', 'Markdown source', () => layout('editor'), ':source'],
      !small.matches && ['Columns2', 'Side by side', () => layout('split'), hint('split')],
      ['Rows2', 'Preview below', () => layout('stack'), hint('stack')],
      [
        'BookOpen',
        settings.preview ? 'Back to editor' : 'Full preview',
        () => command('preview'),
        hint('preview'),
      ],
      null,
      !small.matches && ['ArrowLeftRight', 'Swap sides', () => command('flip'), hint('flip')],
      ['AlignCenter', 'Alignment · ' + settings.alignment, () => command('position'), hint('position')],
    ])
  small.onchange = update
  const clamp = (n: number) => Math.max(25, Math.min(75, Math.round(n)))
  function resize(value: number) {
    const key = app.dataset.layout === 'stack' ? 'stackPercent' : 'splitPercent'
    saveSettings({ [key]: value })
    size(value)
  }
  divider.onpointerdown = (e) => {
    e.preventDefault()
    const box = panes.getBoundingClientRect()
    divider.setPointerCapture(e.pointerId)
    let value: number | undefined
    divider.onpointermove = (e) => {
      const portion =
        app.dataset.layout === 'stack'
          ? (e.clientY - box.top) / box.height
          : (settings.previewSide === 'left' ? box.right - e.clientX : e.clientX - box.left) / box.width
      value = clamp(100 * portion)
      size(value)
    }
    divider.onlostpointercapture = () => {
      divider.onpointermove = null
      if (value !== undefined) resize(value)
    }
  }
  divider.ondblclick = () => resize(50)
  divider.onkeydown = (e) => {
    const stacked = app.dataset.layout === 'stack'
    const negative = stacked ? 'ArrowUp' : 'ArrowLeft'
    const positive = stacked ? 'ArrowDown' : 'ArrowRight'
    if (e.key === 'Escape') return focus()
    if (![negative, positive].includes(e.key)) return
    e.preventDefault()
    const step = (e.key === negative ? -2 : 2) * (!stacked && settings.previewSide === 'left' ? -1 : 1)
    resize(clamp(Number(divider.getAttribute('aria-valuenow')) + step))
  }
  update()
  return { command, focus, update }
}
