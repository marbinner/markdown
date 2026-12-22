import { EditorView } from '@codemirror/view'
import { liveMode } from '../editor/live'
import type { documentOutline } from '../plugins/outline'
import { saveSettings, settings } from '../core/config'
import { defaultSize, fontRange, widthRange, type Command, type Settings } from '../core/settings'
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

export function hint(name: Command) {
  const key = name === 'open' ? settings.keys.find || settings.keys.open : settings.keys[name]
  return settings.vim && key ? 'Space ' + key : undefined
}

const clamp = (n: number, [low, high]: readonly [number, number]) =>
  Math.max(low, Math.min(high, Math.round(n)))

export function workspace(view: EditorView, outline: ReturnType<typeof documentOutline>) {
  const app = $('#app')
  const layoutButton = $('#layout')
  const icons = { live: 'NotebookPen', editor: 'SquarePen' } as const
  const focus = () => view.focus()
  const maxWidth = () => {
    const source = $('#source')
    const taken =
      getComputedStyle(source).flexDirection === 'row'
        ? $('#outline').offsetWidth + (source.querySelector<HTMLElement>('#chat')?.offsetWidth ?? 0)
        : 0
    return clamp(source.clientWidth - taken, widthRange)
  }

  const narrow = matchMedia('(max-width: 720px)')
  let overlay = false
  narrow.onchange = () => {
    if (!narrow.matches) overlay = false
    update()
  }
  function update() {
    const { layout, alignment } = settings
    const before = app.dataset.layout
    app.dataset.layout = layout
    app.dataset.align = alignment
    outline.show(narrow.matches ? overlay : settings.outline)
    view.requestMeasure()
    setIcon(layoutButton, icons[layout])
    if (before !== layout) {
      view.dispatch({
        effects: [
          liveMode.of(layout === 'live'),
          EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }),
        ],
      })
    }
  }
  function change(patch: Partial<Settings>) {
    saveSettings(patch)
    update()
    focus()
  }

  function size(patch: Partial<typeof defaultSize>) {
    saveSettings(patch)
    appearance()
    view.requestMeasure()
    view.dispatch({ scrollIntoView: true })
  }
  function align(alignment: Settings['alignment']) {
    change({ alignment })
    notify('Editor aligned ' + alignment)
  }
  function width(delta: number) {
    const available = maxWidth()
    if (delta > 0 && settings.editorWidth >= available)
      return notify('Editor already fills the available width')
    size({
      editorWidth: clamp(Math.min(settings.editorWidth, available) + delta, [widthRange[0], available]),
    })
    notify('Width · ' + settings.editorWidth + ' px')
  }
  function zoom(delta: number) {
    size({ fontSize: clamp(settings.fontSize + delta, fontRange) })
    notify('Text size · ' + settings.fontSize + ' px')
  }
  const actions = {
    outline: () => {
      if (narrow.matches) {
        overlay = !overlay
        update()
        focus()
      } else change({ outline: !settings.outline })
    },
    live: () => change({ layout: settings.layout === 'live' ? 'editor' : 'live' }),
    source: () => change({ layout: 'editor' }),
    numbered: () => {
      change({ numbered: !settings.numbered })
      notify('Numbered mode ' + (settings.numbered ? 'on' : 'off'))
    },
    position: () => {
      const positions = ['left', 'center', 'right'] as const
      align(positions[(positions.indexOf(settings.alignment) + 1) % 3])
    },
    left: () => align('left'),
    center: () => align('center'),
    right: () => align('right'),
    wider: () => width(40),
    narrower: () => width(-40),
    larger: () => zoom(1),
    smaller: () => zoom(-1),
    resetsize: () => {
      size(defaultSize)
      focus()
      notify('Width and zoom reset')
    },
  }

  function sizeControls() {
    const controls = document.createElement('div')
    controls.id = 'sizing'
    for (const [key, label, range] of [
      ['editorWidth', 'Editor width', widthRange],
      ['fontSize', 'Text size', fontRange],
    ] as const) {
      const row = document.createElement('label')
      const value = document.createElement('span')
      const slider = document.createElement('input')
      slider.type = 'range'
      slider.min = String(range[0])
      slider.max = String(key === 'editorWidth' ? maxWidth() : range[1])
      slider.setAttribute('aria-label', label)
      slider.value = String(settings[key])
      function show() {
        value.textContent = slider.value + ' px'
        slider.setAttribute('aria-valuetext', value.textContent)
      }
      slider.oninput = () => {
        size({ [key]: slider.valueAsNumber })
        show()
      }
      show()
      row.append(label, value, slider)
      controls.append(row)
    }
    return controls
  }
  layoutButton.onclick = () => {
    const { layout } = settings
    dropdown(
      layoutButton,
      [
        [
          'NotebookPen',
          'Live preview',
          () => change({ layout: 'live' }),
          hint('live'),
          layout === 'live',
        ],
        ['SquarePen', 'Markdown source', actions.source, ':source', layout === 'editor'],
        ['ListOrdered', 'Numbered mode', actions.numbered, hint('numbered'), settings.numbered],
        [
          'ListTree',
          'Document outline',
          actions.outline,
          hint('outline'),
          narrow.matches ? overlay : settings.outline,
        ],
        null,
        ['AlignCenter', 'Alignment · ' + settings.alignment, actions.position, hint('position')],
        ['RotateCcw', 'Reset width and zoom', actions.resetsize, hint('resetsize')],
        null,
      ],
      sizeControls(),
    )
  }

  update()
  return { actions, focus, update }
}
