import { $, dialog, icon, modal } from './ui'
import { findFiles, fuzzy, grep, type Hit } from './search'
import { noteName, type Note } from './notebook'
import { settings } from './config'
import type { Command } from './settings'
import { labels, shortcuts, extras, vimHelp, exPrefixes } from './commands'

type Mode = 'findnote' | 'grepnotes' | 'new' | 'commands' | 'shortcuts'
type Action = { label: string; execute?: string; keys: string[] }
type Row = { label: string; positions: number[]; hit?: Hit; action?: Action; create?: string }
type Options = {
  list: () => Note[]
  selected: string
  recent: string[]
  run: (name: string, arg?: string) => void
  open: (path: string, line?: number, column?: number) => void
}

function actions(): Action[] {
  // Alternate bindings should not duplicate a command in the palette.
  const alternate: Partial<Record<Command, Command>> = {
    findnote: 'open',
    stack: 'zen',
    commands: 'shortcuts',
  }
  const aliases = Object.values(alternate)
  const rows: Action[] = []
  for (const name of Object.keys(labels) as Command[]) {
    if (aliases.includes(name)) continue
    const alias = alternate[name]
    const keys = [
      shortcuts[name],
      alias && shortcuts[alias],
      alias && settings.keys[alias] && 'Space ' + settings.keys[alias],
      settings.keys[name] && 'Space ' + settings.keys[name],
      ':' + (exPrefixes[name] ?? name),
    ].filter((s): s is string => !!s)
    rows.push({ label: labels[name], execute: name, keys })
  }
  for (const [label, execute, key] of extras)
    rows.push({ label, execute, keys: [key, ':' + execute].filter(Boolean) })
  for (const [label, key] of vimHelp) rows.push({ label, keys: [key] })
  return rows
}

const keywords: Record<string, string> = {
  findnote: 'find files open file telescope search documents switch note open recent files',
  grepnotes: 'find text live grep search files',
  notes: 'file explorer navigation tree left navbar toggle sidebar',
  commands: 'run actions commands command palette help search keybindings keys keyboard shortcuts',
  narrower: 'narrower reduce shrink width',
  wider: 'wider expand width',
  larger: 'increase font size zoom in',
  smaller: 'decrease font size zoom out',
  config: 'preferences settings keymap config.json',
  remove: 'delete file remove file',
  rename: 'rename file move file',
  new: 'new file create note',
  account: 'login logout sign out git backup',
  stack: 'preview bottom focus mode hide preview',
}

function searchActions(query: string): Row[] {
  const term = query.trim().toLowerCase()
  const key = term.replace(/\s/g, '').replace(/^(ctrl|cmd|⌘)\+?/, 'ctrl')
  return actions()
    .flatMap((action) => {
      const hit = fuzzy(action.label, term)
      const shortcuts = action.keys.map((s) => s.toLowerCase().replaceAll(' ', ''))
      const words = keywords[action.execute ?? ''] ?? ''
      let score = hit?.score
      if (term && action.label.toLowerCase().startsWith(term)) score = (score ?? 0) + 15
      if (term && words.includes(term)) score = Math.max(score ?? 0, 80)
      if (key && shortcuts.some((s) => s.includes(key))) score = Math.max(score ?? 0, 85)
      if (key && shortcuts.some((s) => s === key || s === 'space' + key)) score = 200
      if (score === undefined) return []
      return [{ label: action.label, action, positions: hit?.positions ?? [], score }]
    })
    .sort((a, b) => b.score - a.score)
}

function mark(target: HTMLElement, text: string, positions: number[]) {
  let start = 0
  for (let i = 0; i < positions.length; i++) {
    const first = positions[i]
    while (positions[i + 1] === positions[i] + 1) i++
    const el = document.createElement('mark')
    el.textContent = text.slice(first, positions[i] + 1)
    target.append(text.slice(start, first), el)
    start = positions[i] + 1
  }
  target.append(text.slice(start))
}

export function picker(mode: Mode, opts: Options) {
  const palette = mode === 'commands' || mode === 'shortcuts'
  const content = mode === 'grepnotes'
  const creating = mode === 'new'
  const placeholder = palette
    ? 'Search actions or keybindings…'
    : content
      ? 'Search in all notes…'
      : creating
        ? 'New path, e.g. Research/Limits.md'
        : 'Find a file or type a new path…'
  modal(
    labels[mode],
    `
    <div id="picker">
      <div class="query"><i></i>
        <input type="text" role="combobox" aria-expanded="true" aria-controls="results" aria-autocomplete="list"
          spellcheck="false" autocomplete="off" maxlength="512" autocapitalize="off" aria-label="${placeholder}" placeholder="${placeholder}">
        <span id="count"></span>
      </div>
      <div class="matches">
        <div id="results" role="listbox" aria-label="Results"></div>
        ${palette ? '' : '<div id="excerpt"><b></b><pre></pre></div>'}
      </div>
      <div class="hints"><span>↑ ↓ &nbsp; Move</span><span id="accept-hint"></span>
      ${palette ? '<span>Ctrl or ⌘</span>' : content ? '' : '<span>Ctrl ↵ &nbsp; Create</span>'}
      <span>Esc &nbsp; Close</span></div>
    </div>`,
  )
  $('#picker .query i').replaceWith(icon(palette ? 'Keyboard' : 'Search'))
  const input = $<HTMLInputElement>('#picker input')
  const results = $('#results')
  const count = $('#count')
  const recent = new Map(opts.recent.map((path, i) => [path, i]))
  const rank = (path: string) =>
    path === opts.selected ? recent.size + 1 : (recent.get(path) ?? recent.size)
  const limit = 200
  let more = false
  let rows: Row[] = []
  let index = 0
  function drawPreview() {
    if (palette || !$('#excerpt').clientWidth) return
    const row = rows[index]
    const data = row?.hit
    const note = data && opts.list().find((n) => n.path === data.path)
    $('#excerpt b').textContent = data?.path || row?.create || ''
    const pre = $('#excerpt pre')
    pre.replaceChildren()
    if (!note) {
      pre.textContent = row?.create ? 'New note' : ''
      return
    }
    const lines = note.text.split(/\r?\n/)
    const focus = data?.line ?? 1
    const start = Math.max(0, focus - 7)
    lines.slice(start, start + 40).forEach((line, i) => {
      const el = document.createElement('div')
      const number = document.createElement('span')
      number.textContent = String(start + i + 1)
      el.append(number)
      const active = data?.line === i + start + 1
      el.classList.toggle('match', active)
      const from = active ? Math.max(0, (data.column ?? 0) - 50) : 0
      const column = (data?.column ?? 0) - from
      mark(
        el,
        line.slice(from, from + 300),
        active ? Array.from({ length: input.value.trim().length }, (_, j) => column + j) : [],
      )
      pre.append(el)
    })
    pre.scrollTop = 0
    const match = pre.querySelector<HTMLElement>('.match')
    if (match) pre.scrollTop = match.offsetTop - pre.clientHeight / 3
  }
  function select(next: number) {
    results.children[index]?.setAttribute('aria-selected', 'false')
    index = rows.length ? (next + rows.length) % rows.length : 0
    const active = results.children[index] as HTMLElement | undefined
    if (active && rows[index]) {
      active.setAttribute('aria-selected', 'true')
      active.scrollIntoView({ block: 'nearest' })
      input.setAttribute('aria-activedescendant', active.id)
      count.textContent = index + 1 + ' / ' + rows.length + (more ? '+' : '')
    } else {
      input.removeAttribute('aria-activedescendant')
      count.textContent = ''
    }
    const row = rows[index]
    $('#accept-hint').textContent = row
      ? '↵  ' + (row.create ? 'Create' : !row.action ? 'Open' : row.action.execute ? 'Run' : 'Show key')
      : ''
    drawPreview()
  }
  function choose(row: Row | undefined) {
    if (!row) return
    if (row.action && !row.action.execute) {
      input.value = row.label
      draw()
      input.select()
      return
    }
    dialog.close()
    if (row.action?.execute) {
      const [name, arg] = row.action.execute.split(' ')
      opts.run(name, arg)
    } else if (row.create) opts.run('edit', row.create)
    else if (row.hit) opts.open(row.hit.path, row.hit.line, row.hit.column)
  }
  function draw() {
    const q = input.value.trim()
    let empty = content && !q ? 'Type to search the text of every note.' : 'No matches'
    if (palette) rows = searchActions(q)
    else {
      const notes = opts.list()
      if (!q && !content) notes.sort((a, b) => rank(a.path) - rank(b.path))
      else notes.sort((a, b) => Number(a.path === opts.selected) - Number(b.path === opts.selected))
      const hits = content ? grep(notes, q, limit + 1) : findFiles(notes, q)
      more = hits.length > limit
      rows = hits.slice(0, limit).map((hit) => ({ label: hit.label, positions: hit.positions, hit }))
      if (creating && !q) {
        rows = []
        empty = 'Type a file name. Use / to create a folder.'
      }
      if (!content && q) {
        try {
          const path = noteName(q)
          const existing = notes.find((n) => n.path === path)
          if (existing) {
            const exact = rows.find((r) => r.hit?.path === path)
            if (exact) rows = [exact, ...rows.filter((r) => r !== exact)]
          } else {
            const create = { label: 'Create ' + path, positions: [], create: path }
            if (creating) rows.unshift(create)
            else rows.push(create)
          }
        } catch (e) {
          empty = (e as Error).message
        }
      }
    }
    results.replaceChildren()
    if (!rows.length) {
      const p = document.createElement('p')
      p.textContent = empty
      results.append(p)
    }
    rows.forEach((row, i) => {
      const item = document.createElement('div')
      item.id = 'result-' + i
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', 'false')
      const label = document.createElement('div')
      if (row.hit?.line) {
        const meta = document.createElement('small')
        meta.textContent = row.hit.path + ' · ' + row.hit.line
        label.append(meta)
      }
      mark(label, row.label, row.positions)
      if (row.action && !row.action.execute) item.classList.add('reference-key')
      if (!palette) item.append(icon(row.create ? 'FilePlus2' : 'FileText'))
      item.append(label)
      if (row.hit && !content && (row.hit.path === opts.selected || (!q && recent.has(row.hit.path)))) {
        const badge = document.createElement('small')
        badge.textContent = row.hit.path === opts.selected ? 'current' : 'recent'
        item.append(badge)
      }
      for (const shortcut of row.action?.keys ?? []) {
        const key = document.createElement('kbd')
        key.textContent = shortcut
        item.append(key)
      }
      item.onmousedown = (e) => e.preventDefault()
      item.onclick = () => choose(row)
      results.append(item)
    })
    select(0)
  }
  input.oninput = draw
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      const create = !palette && !content && (e.ctrlKey || e.metaKey)
      if (!create) choose(rows[index])
      else if (input.value.trim()) {
        try {
          const path = noteName(input.value)
          choose(rows.find((row) => row.create === path || row.hit?.path === path))
        } catch {
          // The current query does not describe a valid note path.
          input.select()
        }
      }
      return
    }
    const key = e.key
    if (key === 'ArrowDown' || (e.ctrlKey && ['n', 'j'].includes(key))) select(index + 1)
    else if (key === 'ArrowUp' || (e.ctrlKey && key === 'k')) select(index - 1)
    else return
    e.preventDefault()
  }
  draw()
  input.focus()
}
