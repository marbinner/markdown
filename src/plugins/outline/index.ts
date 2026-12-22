import { Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { touch } from '../../core/config'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import type { Heading } from '../../render/render'
import { icon } from '../../ui/icons'
import './style.css'

type Row = { heading: Heading; button: HTMLButtonElement; parent?: Row }

function createOutline(editor: PluginEditor) {
  const panel = editor.panel('outline', 'Document outline')
  const nav = panel.element
  nav.role = 'navigation'
  const root = document.createElement('div')
  root.id = 'outline-list'
  nav.append(root)
  // A narrow screen has no room beside the text. Open the outline above it
  // for a moment there, without changing the saved preference.
  const narrow = matchMedia('(max-width: 720px)')
  let floating = false
  const jump = (line: number) => editor.open(editor.position().path, line)
  let headings: Heading[] = []
  let rows: Row[] = []
  let current: Row | undefined
  let cursor = 1
  const folded = new Set<string>()

  function highlight() {
    if (!panel.open) return
    let low = 0,
      high = rows.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (rows[mid].heading.line <= cursor) low = mid + 1
      else high = mid
    }
    let next: Row | undefined = rows[low - 1]
    while (next?.button.closest('[hidden]')) next = next.parent
    if (next === current) return
    current?.button.removeAttribute('aria-current')
    current = next
    if (!current) return
    current.button.setAttribute('aria-current', 'location')
    if (!root.contains(document.activeElement)) current.button.scrollIntoView({ block: 'nearest' })
  }
  function draw() {
    if (!panel.open) return
    root.replaceChildren()
    current = undefined
    rows = []
    if (!headings.length) return
    const top = document.createElement('ol')
    root.append(top)
    const stack: { row: Row; children: HTMLOListElement }[] = []
    const seen = new Map<string, number>()
    for (const [i, heading] of headings.entries()) {
      const { title, level, line } = heading
      while (stack.length && stack.at(-1)!.row.heading.level >= level) stack.pop()
      const parent = stack.at(-1)
      const item = document.createElement('li')
      item.dataset.level = String(level)
      const bar = document.createElement('div')
      const button = document.createElement('button')
      button.className = 'section-link'
      const label = heading.number ? heading.number + ' ' + title : title
      button.textContent = label
      button.dataset.line = String(line)
      button.setAttribute('aria-label', label)
      button.title = label + ' · Line ' + line
      button.onclick = () => {
        if (panel.floats) toggle()
        jump(line)
      }
      bar.append(button)
      item.append(bar)
      const list = parent?.children ?? top
      list.append(item)
      const row = { heading, button, parent: parent?.row }
      rows.push(row)
      if (headings[i + 1]?.level > level) {
        const children = document.createElement('ol')
        const count = seen.get(title) ?? 0
        seen.set(title, count + 1)
        const key = count + ':' + title
        const fold = document.createElement('button')
        fold.className = 'fold'
        fold.append(icon('ChevronUp'))
        function expand(open: boolean) {
          fold.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + title)
          fold.setAttribute('aria-expanded', String(open))
          children.hidden = !open
        }
        expand(!folded.has(key))
        fold.onclick = () => {
          if (children.hidden) folded.delete(key)
          else folded.add(key)
          expand(!!children.hidden)
          highlight()
        }
        bar.prepend(fold)
        item.append(children)
        stack.push({ row, children })
      }
    }
    highlight()
  }
  nav.onkeydown = (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Escape') {
      event.preventDefault()
      toggle()
      editor.focus()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = rows.filter(({ button }) => !button.closest('[hidden]'))
    const index = buttons.findIndex((row) => row.button.parentElement?.contains(document.activeElement))
    const row = buttons[index]
    if (event.key === 'Home') buttons[0]?.button.focus()
    else if (event.key === 'End') buttons.at(-1)?.button.focus()
    else if (event.key === 'ArrowDown') buttons[index + 1]?.button.focus()
    else if (event.key === 'ArrowUp') buttons[index - 1]?.button.focus()
    else if (row) {
      const fold = row.button.parentElement?.querySelector<HTMLButtonElement>('.fold')
      const right = event.key === 'ArrowRight'
      if (fold && (fold.getAttribute('aria-expanded') === 'true') !== right) fold.click()
      else if (!right) row.parent?.button.focus()
      else if (fold) buttons[index + 1]?.button.focus()
    }
  }
  editor.on('note.opened', ({ line }) => {
    cursor = line
    headings = []
    folded.clear()
    draw()
  })
  editor.on('selection.changed', ({ line }) => {
    if (cursor === line) return
    cursor = line
    highlight()
  })
  editor.onRender((blocks) => {
    const next = blocks.flatMap((block) => block.heading ?? [])
    if (
      next.length === headings.length &&
      next.every(
        ({ level, line, title, number }, i) =>
          level === headings[i].level &&
          line === headings[i].line &&
          title === headings[i].title &&
          number === headings[i].number,
      )
    )
      return
    headings = next
    draw()
  })

  function show() {
    const on = narrow.matches ? floating : editor.settings.outline
    if (panel.open === on) return
    panel.show(on)
    if (on) draw()
  }
  function toggle() {
    if (narrow.matches) {
      floating = !floating
      show()
    } else editor.saveSettings({ outline: !editor.settings.outline })
    // This would open the on-screen keyboard on top of the outline.
    if (!touch()) editor.focus()
  }
  function resized() {
    if (!narrow.matches) floating = false
    show()
  }
  editor.on('settings.changed', ({ fields }) => {
    if (fields.includes('outline')) show()
  })
  editor.onEscape(() => {
    if (!panel.floats) return false
    toggle()
    return true
  })
  narrow.addEventListener('change', resized)
  cursor = editor.position().line
  show()
  return {
    toggle,
    open: () => panel.open,
    /** Jump to the next or previous heading. */
    move(direction: 1 | -1) {
      const next =
        direction > 0 ? headings.find((h) => h.line > cursor) : headings.findLast((h) => h.line < cursor)
      if (next) jump(next.line)
    },
    stop: () => narrow.removeEventListener('change', resized),
  }
}

let active: ReturnType<typeof createOutline> | undefined

// Alt with an arrow key moves between headings while the outline is open.
function moveKeys(event: KeyboardEvent) {
  if (!active?.open() || !event.altKey) return false
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return false
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false
  active.move(event.key === 'ArrowUp' ? -1 : 1)
  return true
}

export const outline: Plugin = {
  id: 'outline',
  label: 'Document outline',
  description: 'Lists the headings of the note beside the text.',
  commands: {
    outline: {
      label: 'Toggle document outline',
      leader: 'm',
      shortcut: 'Ctrl Shift O',
      phrases:
        'table of contents, toc, heading outline, headings, sections, section list, document structure, heading tree, outline sidebar, heading navigation, hierarchy',
      menu: { label: 'Document outline', icon: 'ListTree', pressed: () => !!active?.open() },
      run: () => active?.toggle(),
    },
  },
  extensions: () => Prec.highest(EditorView.domEventHandlers({ keydown: moveKeys })),
  start(editor) {
    active = createOutline(editor)
    return () => {
      active?.stop()
      active = undefined
    }
  },
}
