import { EditorView } from '@codemirror/view'
import { liveMode } from './live'
import type { documentOutline } from './outline'
import { saveSettings, settings } from './config'
import { defaultSize, fontRange, widthRange, type Command, type Settings } from './settings'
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

  function update() {
    const { layout, alignment } = settings
    const before = app.dataset.layout
    app.dataset.layout = layout
    app.dataset.align = alignment
    outline.show(settings.outline)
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
  function command(name: string) {
    switch (name) {
      case 'outline':
        change({ outline: !settings.outline })
        break
      case 'live':
        change({ layout: settings.layout === 'live' ? 'editor' : 'live' })
        break
      case 'source':
        change({ layout: 'editor' })
        break
      case 'position': {
        const positions = ['left', 'center', 'right'] as const
        command(positions[(positions.indexOf(settings.alignment) + 1) % 3])
        break
      }
      case 'left':
      case 'center':
      case 'right':
        change({ alignment: name })
        notify('Editor aligned ' + name)
        break
      case 'wider':
      case 'narrower': {
        const available = maxWidth()
        if (name === 'wider' && settings.editorWidth >= available) {
          notify('Editor already fills the available width')
          break
        }
        const width = Math.min(settings.editorWidth, available)
        size({ editorWidth: clamp(width + (name === 'wider' ? 40 : -40), [widthRange[0], available]) })
        notify('Editor width · ' + settings.editorWidth + ' px')
        break
      }
      case 'larger':
      case 'smaller':
        size({ fontSize: clamp(settings.fontSize + (name === 'larger' ? 1 : -1), fontRange) })
        notify('Text size · ' + settings.fontSize + ' px')
        break
      case 'resetsize':
        size(defaultSize)
        notify('Width and zoom reset')
        break
      default:
        return false
    }
    return true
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
        ['SquarePen', 'Markdown source', () => command('source'), ':source', layout === 'editor'],
        ['ListTree', 'Document outline', () => command('outline'), hint('outline'), settings.outline],
        null,
        [
          'AlignCenter',
          'Alignment · ' + settings.alignment,
          () => command('position'),
          hint('position'),
        ],
        [
          'RotateCcw',
          'Reset width and zoom',
          () => {
            command('resetsize')
            focus()
          },
          hint('resetsize'),
        ],
        null,
      ],
      sizeControls(),
    )
  }

  update()
  return { command, focus, update }
}
