import { icon } from '../ui/icons'
import { $, dialog, modal } from '../ui/ui'
import { searchInBackground } from './searchClient'
import { findFiles, noteIndex, grep, type Hit } from './search'
import { noteName, visible, visibleNotes, type Note } from '../notebook/notebook'
import { settings, touch } from '../core/config'
import { commandSearch, type PaletteAction } from '../core/commands'
import { coreCommands } from '../core/coreCommands'

// A titled subset only offers existing notes supplied by the caller.
type Mode = 'open' | 'grepnotes' | 'new' | 'commands' | { title: string }
type Row = { label: string; positions: number[]; hit?: Hit; action?: PaletteAction; create?: string }
export type PickerSelection = { query: string; path: string; index: number }
type Options = {
  notes: ReadonlyMap<string, Note>
  selected: string
  recent: string[]
  run: (name: string, arg?: string) => void
  open: (path: string, line?: number, column?: number) => void
  remove?: (note: Note, selection: PickerSelection) => void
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

export function picker(mode: Mode, opts: Options, restore?: PickerSelection) {
  const palette =
    mode === 'commands' ? commandSearch(settings.keys, settings.plugins, settings.vim) : undefined
  const read = noteIndex()
  const subset = typeof mode === 'object'
  const title = subset ? mode.title : coreCommands[mode].label
  const content = mode === 'grepnotes'
  const creating = mode === 'new'
  const placeholder = subset
    ? title
    : palette
      ? 'Search actions or keybindings…'
      : content
        ? 'Search in all notes…'
        : creating
          ? 'New path, e.g. Research/Limits.md'
          : 'Search filenames and text or type a new path…'
  modal(
    title,
    `
    <div id="picker">
      <div class="query"><i></i>
        <input type="text" role="combobox" aria-expanded="true" aria-controls="results" aria-autocomplete="list"
          spellcheck="false" autocomplete="off" maxlength="512" autocapitalize="off" aria-label="${placeholder}">
      </div>
      <div class="matches">
        <div id="results" role="listbox" aria-label="Results"></div>
        ${palette ? '' : '<div id="excerpt"><b></b><pre></pre></div>'}
      </div>
    </div>`,
  )
  $('#picker .query i').replaceWith(icon(palette ? 'Keyboard' : 'Search'))
  const input = $<HTMLInputElement>('#picker input')
  if (restore) input.value = restore.query
  const results = $('#results')
  const recent = new Map(opts.recent.map((path, i) => [path, i]))
  const rank = (path: string) =>
    path === opts.selected ? recent.size + 1 : (recent.get(path) ?? recent.size)
  const limit = 200
  const hints = settings.vim || !touch()
  let rows: Row[] = []
  let index = 0
  let revision = 0
  let waiting = false
  let accept = false
  let move = 0
  function drawPreview() {
    if (palette || !$('#excerpt').clientWidth) return
    const row = rows[index]
    const data = row?.hit
    const note = data && visible(opts.notes.get(data.path))
    $('#excerpt b').textContent = data?.path || row?.create || ''
    const pre = $('#excerpt pre')
    pre.replaceChildren()
    if (!note) {
      pre.textContent = row?.create ? 'New note' : ''
      return
    }
    const { lines } = read(note)
    const focus = data?.line ?? 1
    const start = Math.max(0, focus - 7)
    lines.slice(start, start + 40).forEach((line, i) => {
      const el = document.createElement('div')
      const active = data?.line === i + start + 1
      el.classList.toggle('match', active)
      const from = active ? Math.max(0, (data.column ?? 0) - 50) : 0
      const positions = active ? data.positions.map((pos) => pos + (data.offset ?? 0) - from) : []
      mark(el, line.slice(from, from + Math.max(300, (positions.at(-1) ?? 0) + 1)), positions)
      pre.append(el)
    })
    pre.scrollTop = 0
    const match = pre.querySelector<HTMLElement>('.match')
    if (match) pre.scrollTop = match.offsetTop - pre.clientHeight / 3
  }
  function select(next: number) {
    results.children[index]?.setAttribute('aria-selected', 'false')
    index = rows.length ? ((next % rows.length) + rows.length) % rows.length : 0
    const active = results.children[index] as HTMLElement | undefined
    if (active && rows[index]) {
      active.setAttribute('aria-selected', 'true')
      active.scrollIntoView({ block: 'nearest' })
      input.setAttribute('aria-activedescendant', active.id)
    } else {
      input.removeAttribute('aria-activedescendant')
    }
    drawPreview()
  }
  function choose(row: Row | undefined) {
    if (!row || waiting) return
    if (row.action && !row.action.execute) {
      input.value = row.label
      draw()
      input.select()
      return
    }
    dialog.close()
    if (row.action?.execute) opts.run(row.action.execute)
    else if (row.create) opts.run('edit', row.create)
    else if (row.hit) opts.open(row.hit.path, row.hit.line, row.hit.column)
  }
  function draw() {
    const q = input.value.trim()
    const request = ++revision
    move = 0
    accept = false
    waiting = false
    results.removeAttribute('aria-busy')
    if (palette) {
      rows = palette(q)
      paint('No matches. Try “bigger text” or “Ctrl O”.')
      return
    }
    const notes = visibleNotes(opts.notes)
    if (!q && !content) notes.sort((a, b) => rank(a.path) - rank(b.path))
    else notes.sort((a, b) => Number(a.path === opts.selected) - Number(b.path === opts.selected))
    function finish(matches?: Hit[]) {
      if (request !== revision || !input.isConnected || !dialog.open) return
      waiting = false
      results.removeAttribute('aria-busy')
      let empty = content && !q ? '' : 'No matches'
      const hits =
        matches ?? (content ? grep(notes, q, limit, read) : findFiles(notes, q, !creating, read))
      rows = hits.slice(0, limit).map((hit) => ({ label: hit.label, positions: hit.positions, hit }))
      if (creating && !q) {
        rows = []
        empty = ''
      }
      if (!content && !subset && q) {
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
      // Cancellation returns to the same path. After deletion, prefer the
      // next note (or the previous one at the end) over the Create row.
      if (restore && input.value === restore.query) {
        const same = rows.findIndex((row) => row.hit?.path === restore?.path)
        const last = rows.findLastIndex((row) => row.hit)
        move += same >= 0 ? same : Math.max(0, Math.min(restore.index, last))
      }
      restore = undefined
      paint(empty)
      if (accept) choose(rows[index])
    }
    if (
      q &&
      !creating &&
      (notes.length > 80 || notes.reduce((size, n) => size + n.text.length, 0) > 200000)
    ) {
      waiting = true
      results.setAttribute('aria-busy', 'true')
      searchInBackground({ notes, query: q, content, limit, finish })
    } else finish()
  }
  function paint(empty: string) {
    results.replaceChildren()
    if (!rows.length && empty) {
      const p = document.createElement('p')
      p.textContent = empty
      results.append(p)
    }
    const items = document.createDocumentFragment()
    rows.forEach((row, i) => {
      const item = document.createElement('div')
      item.id = 'result-' + i
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', 'false')
      const label = document.createElement('div')
      if (content && row.hit?.line) {
        const meta = document.createElement('small')
        meta.textContent = row.hit.path + ' · ' + row.hit.line
        label.append(meta)
      }
      if (row.hit && !content) {
        const { path, line } = row.hit
        const start = path.lastIndexOf('/') + 1
        const directory = document.createElement('span')
        directory.className = 'directory'
        const positions = line ? [] : row.positions
        mark(
          directory,
          path.slice(0, start),
          positions.filter((p) => p < start),
        )
        const file = document.createElement('span')
        mark(
          file,
          path.slice(start),
          positions.filter((p) => p >= start).map((p) => p - start),
        )
        label.className = 'path'
        label.title = path
        if (start) label.append(directory)
        label.append(file)
      } else mark(label, row.label, row.positions)
      item.append(label)
      const keys = row.action?.keys ?? []
      if (keys.length && hints) {
        const key = document.createElement('kbd')
        key.textContent = keys[0].replace('ArrowLeft', '←').replace('ArrowRight', '→')
        key.title = keys.join(' · ')
        item.append(key)
      }
      item.onmousedown = (e) => e.preventDefault()
      item.onclick = () => choose(row)
      items.append(item)
    })
    results.append(items)
    select(move)
  }
  input.oninput = draw
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (
      mode === 'open' &&
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      !e.shiftKey &&
      e.key.toLowerCase() === 'd'
    ) {
      e.preventDefault()
      const hit = rows[index]?.hit
      if (waiting || e.repeat || !hit) return
      const note = visible(opts.notes.get(hit.path))
      if (note) opts.remove?.(note, { query: input.value, path: hit.path, index })
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const create = !palette && !content && !subset && (e.ctrlKey || e.metaKey)
      if (!create && waiting) accept = true
      else if (!create) choose(rows[index])
      else if (input.value.trim()) {
        try {
          const path = noteName(input.value)
          dialog.close()
          opts.run('edit', path)
        } catch {
          // The current query does not describe a valid note path.
          input.select()
        }
      }
      return
    }
    const key = e.key
    const delta =
      key === 'ArrowDown' || (e.ctrlKey && key === 'j')
        ? 1
        : key === 'ArrowUp' || (e.ctrlKey && key === 'k')
          ? -1
          : 0
    if (!delta) return
    if (waiting) move += delta
    else select(index + delta)
    e.preventDefault()
  }
  draw()
  input.focus()
}
