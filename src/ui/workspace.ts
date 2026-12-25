import { hasOwnWindow } from '../core/address'
import { EditorView } from '@codemirror/view'
import { liveMode, renderAll } from '../editor/live'
import { shortcutOf } from '../core/commands'
import { saveSettings, settings, touch } from '../core/config'
import { defaultSize, fontRange, fonts, widthRange, type Font, type Settings } from '../core/settings'
import { setIcon } from './icons'
import { openOwnWindow, ownWindowLabel } from './ownWindow'
import { $, dropdown, notify, type Item } from './ui'
import { focusNote } from './viewport'

const system = matchMedia('(prefers-color-scheme: dark)')
export function appearance() {
  const root = document.documentElement
  const dark = settings.theme === 'system' ? system.matches : settings.theme === 'dark'
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.font = settings.font
  root.style.setProperty('--size', settings.fontSize + 'px')
  root.style.setProperty('--measure', settings.editorWidth + 'px')
  // The bar at the top of a window of its own has the color of the page.
  const color = getComputedStyle(root).getPropertyValue('--editor').trim()
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]'))
    if (color) meta.content = color
}
system.onchange = appearance

/** The keys to show next to a command. */
export function hint(name: string) {
  if (!settings.vim) return touch() ? undefined : shortcutOf(name)
  const key = name === 'open' ? settings.keys.find || settings.keys.open : settings.keys[name]
  return key ? 'Space ' + key : shortcutOf(name)
}

const clamp = (n: number, [low, high]: readonly [number, number]) =>
  Math.max(low, Math.min(high, Math.round(n)))

export function workspace(view: EditorView, pluginItems: () => Item[]) {
  const app = $('#app')
  const layoutButton = $('#layout')
  const icons = { live: 'NotebookPen', editor: 'SquarePen' } as const
  const focus = () => focusNote(view)
  const maxWidth = () => {
    const source = $('#source')
    const taken =
      getComputedStyle(source).flexDirection === 'row'
        ? [...source.querySelectorAll<HTMLElement>('.side-panel, #chat')].reduce(
            (width, panel) => width + panel.offsetWidth,
            0,
          )
        : 0
    return clamp(source.clientWidth - taken, widthRange)
  }

  function update(chosen = false) {
    const { layout, alignment } = settings
    const before = app.dataset.layout
    app.dataset.layout = layout
    app.dataset.align = alignment
    view.requestMeasure()
    setIcon(layoutButton, icons[layout])
    const mode = liveMode.of(layout === 'live')
    const { head } = view.state.selection.main
    if (before !== layout)
      view.dispatch({ effects: [mode, EditorView.scrollIntoView(head, { y: 'center' })] })
    // It may still end what a plugin shows instead.
    else if (chosen) view.dispatch({ effects: mode })
  }
  function change(patch: Partial<Settings>) {
    saveSettings(patch)
    update('layout' in patch)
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
  function font(name?: string) {
    const names = Object.keys(fonts) as Font[]
    const next = name || names[(names.indexOf(settings.font) + 1) % names.length]
    const chosen = names.find((id) => id === next.toLowerCase())
    if (!chosen) return notify('Choose ' + names.join(', ') + '.')
    saveSettings({ font: chosen })
    appearance()
    update()
    focus()
    notify('Font · ' + fonts[chosen])
  }
  const actions = {
    window: openOwnWindow,
    font,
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

  function sizeControls(narrow: boolean) {
    const controls = document.createElement('div')
    controls.id = 'sizing'
    for (const [key, label, range] of [
      ['editorWidth', 'Editor width', widthRange],
      ['fontSize', 'Text size', fontRange],
    ] as const) {
      if (narrow && key === 'editorWidth') continue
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
    const layout = view.state.facet(renderAll) ? undefined : settings.layout
    // On a phone the text fills the window, so there is nothing to place.
    const narrow = touch() && innerWidth <= 740
    dropdown(
      layoutButton,
      [
        ['NotebookPen', 'Live view', () => change({ layout: 'live' }), hint('live'), layout === 'live'],
        [
          'SquarePen',
          'Markdown source',
          actions.source,
          settings.vim ? ':source' : undefined,
          layout === 'editor',
        ],
        null,
        ['ListOrdered', 'Numbered mode', actions.numbered, hint('numbered'), settings.numbered],
        ...pluginItems(),
        null,
        !narrow && [
          'AlignCenter',
          'Alignment · ' + settings.alignment,
          actions.position,
          hint('position'),
        ],
        ['Type', 'Font · ' + fonts[settings.font], () => font(), hint('font')],
        [
          'RotateCcw',
          narrow ? 'Reset text size' : 'Reset width and zoom',
          actions.resetsize,
          hint('resetsize'),
        ],
        !hasOwnWindow() && [
          touch() ? 'Smartphone' : 'AppWindow',
          ownWindowLabel(),
          openOwnWindow,
          hint('window'),
        ],
        null,
      ],
      sizeControls(narrow),
    )
  }

  // Letters of another size move the lines.
  document.fonts.addEventListener('loadingdone', () => view.requestMeasure())
  update()
  return { actions, focus, update }
}
