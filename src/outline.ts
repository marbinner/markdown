import type { Block, Heading } from './render'
import { $, icon } from './ui'

type Row = { heading: Heading; button: HTMLButtonElement; parent?: Row }

export function documentOutline(jump: (line: number) => void) {
  const root = $('#outline')
  let headings: Heading[] = []
  let rows: Row[] = []
  let current: Row | undefined
  let cursor = 1
  const folded = new Set<string>()

  function highlight() {
    if (root.hidden) return
    let next = rows.findLast((row) => row.heading.line <= cursor)
    while (next?.button.closest('[hidden]')) next = next.parent
    if (next === current) return
    current?.button.removeAttribute('aria-current')
    current = next
    if (!current) return
    current.button.setAttribute('aria-current', 'location')
    if (!root.contains(document.activeElement)) current.button.scrollIntoView({ block: 'nearest' })
  }
  function draw() {
    if (root.hidden) return
    root.replaceChildren()
    current = undefined
    rows = []
    if (!headings.length) {
      const hint = document.createElement('p')
      hint.textContent = 'Add a heading with # to start your outline.'
      root.append(hint)
      return
    }
    const top = document.createElement('ol')
    root.append(top)
    const stack: { row: Row; children: HTMLOListElement }[] = []
    const seen = new Map<string, number>()
    for (const [i, heading] of headings.entries()) {
      const { title, level, line } = heading
      while (stack.length && stack.at(-1)!.row.heading.level >= level) stack.pop()
      const parent = stack.at(-1)
      const item = document.createElement('li')
      const bar = document.createElement('div')
      const button = document.createElement('button')
      button.className = 'section-link'
      button.textContent = title
      button.title = title + ' · Line ' + line
      button.onclick = () => jump(line)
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
  return {
    show(on: boolean) {
      root.hidden = !on
      if (on) draw()
    },
    reset() {
      headings = []
      folded.clear()
      draw()
    },
    update(blocks: Block[]) {
      const next = blocks.flatMap((block) => block.heading ?? [])
      if (
        next.length === headings.length &&
        next.every(
          ({ level, line, title }, i) =>
            level === headings[i].level && line === headings[i].line && title === headings[i].title,
        )
      )
        return
      headings = next
      draw()
    },
    cursor(line: number) {
      if (cursor === line) return
      cursor = line
      highlight()
    },
    move(direction: number) {
      const next =
        direction > 0 ? headings.find((h) => h.line > cursor) : headings.findLast((h) => h.line < cursor)
      if (next) jump(next.line)
    },
  }
}
