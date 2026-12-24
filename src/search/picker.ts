import { icon } from '../ui/icons'
import { $, dialog, modal } from '../ui/ui'
import { searchInBackground } from './searchClient'
import { findFiles, noteIndex, grep, type Hit } from './search'
import { highlights } from './words'
import { combiners } from '../notebook/merge'
import { isArchive } from '../notebook/stream'
import { noteName, visible, visibleNotes, type Note } from '../notebook/notebook'
import { settings, touch } from '../core/config'
import { commandSearch, type PaletteAction } from '../core/commands'
import { coreCommands } from '../core/coreCommands'

// A titled subset only offers existing notes supplied by the caller.
type Mode = 'open' | 'grepnotes' | 'new' | 'commands' | { title: string }
type Row = { label: string; positions: number[]; hit?: Hit; action?: PaletteAction; create?: string }
export type PickerSelection = { query: string; path?: string; index: number }
/** Where each note has what someone looks for, by path. */
export type Places = ReadonlyMap<string, { line: number; column: number }>
type Options = {
  notes: ReadonlyMap<string, Note>
  selected: string
  recent: string[]
  /** What the preview shows of a note when the search has no line of its own. */
  places?: Places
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

function pathName({ path, names }: Hit) {
  const start = path.lastIndexOf('/') + 1
  const name = document.createElement('div')
  name.className = 'path'
  name.title = path
  const directory = document.createElement('span')
  directory.className = 'directory'
  mark(
    directory,
    path.slice(0, start),
    names.filter((pos) => pos < start),
  )
  const file = document.createElement('span')
  mark(
    file,
    path.slice(start),
    names.filter((pos) => pos >= start).map((pos) => pos - start),
  )
  if (start) name.append(directory)
  name.append(file)
  return name
}

// A path or a single word is a name for a new note. Several words are more
// likely a search, so Enter should not create a note from them right away.
const isPath = (query: string) => /\/|\.md$/i.test(query)
const isSearch = (query: string) => /\s/.test(query) && !isPath(query)

function textHint(query: string) {
  if (!query) return 'Type a few words in any order to find every note that has them all.'
  return /\s/.test(query)
    ? 'No note has all of these words. Try fewer or shorter ones.'
    : 'No note contains “' + query + '”.'
}

// Smaller windows show the text that matches below its name instead.
const wide = matchMedia('(min-width: 741px)')

export function picker(mode: Mode, opts: Options, restore?: PickerSelection) {
  const palette =
    mode === 'commands' ? commandSearch(settings.keys, settings.plugins, settings.vim) : undefined
  const read = noteIndex()
  const subset = typeof mode === 'object'
  const title = subset ? mode.title : coreCommands[mode].label
  const content = mode === 'grepnotes'
  const creating = mode === 'new'
  const hints = settings.vim || !touch()
  const placeholder = subset
    ? title
    : {
        open: 'Find a note, or type a new name…',
        new: 'Name or path, such as Research/Limits',
        grepnotes: 'Search the text of all notes…',
        commands: hints ? 'Search commands and keys…' : 'Search commands…',
      }[mode]
  modal(
    title,
    `
    <div id="picker">
      <div class="query"><i></i>
        <input type="text" role="combobox" aria-expanded="true" aria-controls="options" aria-autocomplete="list"
          spellcheck="false" autocomplete="off" maxlength="512" autocapitalize="off" aria-label="${placeholder}" placeholder="${placeholder}">
      </div>
      <div class="matches">
        <div id="results">
          <p role="status"></p>
          <div id="options" role="listbox" aria-label="Results"></div>
        </div>
        ${palette ? '' : '<div id="excerpt"><b></b><pre></pre></div>'}
      </div>
    </div>`,
  )
  $('#picker .query i').replaceWith(icon(palette ? 'Keyboard' : 'Search'))
  const input = $<HTMLInputElement>('#picker input')
  if (restore) input.value = restore.query
  const status = $('#results p')
  const results = $('#options')
  const recent = new Map(opts.recent.map((path, i) => [path, i]))
  const rank = (path: string) =>
    path === opts.selected ? recent.size + 1 : (recent.get(path) ?? recent.size)
  const limit = 200
  let rows: Row[] = []
  let drawn: string | undefined // The search that the rows belong to
  let index = 0 // -1 while nothing is selected
  let revision = 0
  let waiting = false
  let accept = false
  let move = 0
  const hasPreview = () => !palette && wide.matches
  function drawPreview() {
    if (!hasPreview()) return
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
    const place = data.line ? data : opts.places?.get(data.path)
    const focus = place?.line ?? 1
    const start = Math.max(0, focus - 7)
    lines.slice(start, start + 40).forEach((line, i) => {
      const el = document.createElement('div')
      const active = place?.line === i + start + 1
      el.classList.toggle('match', active)
      const column = active ? (place.column ?? 0) : 0
      const from = column > 200 ? column - 50 : 0
      const part = line.slice(from, from + (active ? 2000 : 300))
      const positions = highlights(part, input.value, active && data.loose)
      mark(el, part.slice(0, Math.max(300, (positions.at(-1) ?? 0) + 1)), positions)
      pre.append(el)
    })
    pre.scrollTop = 0
    const match = pre.querySelector<HTMLElement>('.match')
    if (match) pre.scrollTop = match.offsetTop - pre.clientHeight / 3
  }
  const option = () => results.querySelector<HTMLElement>('#result-' + index)
  function select(next: number) {
    option()?.setAttribute('aria-selected', 'false')
    index = rows.length ? ((next % rows.length) + rows.length) % rows.length : 0
    const active = option()
    if (active) {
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
  function enter() {
    if (index < 0) select(0)
    else choose(rows[index])
  }
  function draw() {
    const q = input.value.trim()
    // Another window can change a note meanwhile. Stay on the selected row.
    if (q === drawn && rows.length && !waiting) {
      if (palette) return
      restore = { query: input.value, path: rows[index]?.hit?.path, index }
    }
    drawn = q
    const request = ++revision
    move = 0
    accept = false
    waiting = false
    results.removeAttribute('aria-busy')
    if (palette) {
      rows = palette(q)
      paint('No matches. Try “bigger text”' + (hints ? ' or “Ctrl O”.' : '.'))
      return
    }
    const notes = visibleNotes(opts.notes)
    // Recent notes win ties, then short names. The open note comes last, and then
    // what a plugin keeps, such as a list that repeats the titles of other notes.
    // The archive repeats what became a part of others.
    const kept = ({ path }: Note) => (isArchive(path) ? 2 : Number(!!q && combiners.has(path)))
    const length = (note: Note) => (q && !content ? note.path.length : 0)
    notes.sort((a, b) => kept(a) - kept(b) || rank(a.path) - rank(b.path) || length(a) - length(b))
    function finish(matches?: Hit[]) {
      if (request !== revision || !input.isConnected || !dialog.open) return
      waiting = false
      results.removeAttribute('aria-busy')
      let empty = content ? textHint(q) : notes.length ? 'No matches' : 'No notes yet. Type a name.'
      const hits =
        matches ?? (content ? grep(notes, q, limit, read) : findFiles(notes, q, !creating, read, limit))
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
            if (creating || (isPath(q) && rows.every((row) => row.hit?.loose))) rows.unshift(create)
            else rows.push(create)
          }
        } catch (e) {
          empty = (e as Error).message
        }
      }
      // Cancellation returns to the same path. After deletion, prefer the
      // next note (or the previous one at the end) over the Create row.
      if (restore && input.value === restore.query) {
        const { path, index } = restore
        const isSame = (row?: Row) => row?.hit?.path === path
        const same = isSame(rows[index]) ? index : rows.findIndex(isSame)
        const last = rows.findLastIndex((row) => row.hit)
        move += Math.max(0, same >= 0 ? same : Math.min(index, last))
      }
      restore = undefined
      paint(empty, !creating && !!rows[0]?.create && isSearch(q))
      if (accept) enter()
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
  function paint(empty: string, undecided = false) {
    status.textContent = undecided || !rows.length ? empty : ''
    const preview = hasPreview()
    const items = document.createDocumentFragment()
    rows.forEach((row, i) => {
      const item = document.createElement('div')
      item.id = 'result-' + i
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', 'false')
      const label = document.createElement('div')
      if (content && row.hit?.line) {
        const meta = document.createElement('small')
        mark(meta, row.hit.path, row.hit.names)
        meta.append(' · ' + row.hit.line)
        label.append(meta)
      }
      if (row.hit && !content) {
        label.append(pathName(row.hit))
        // Without a preview, show the text that matches below the name.
        if (row.hit.line && !preview) {
          const text = document.createElement('small')
          mark(text, row.label, row.positions)
          label.append(text)
        }
      } else mark(label, row.label, row.positions)
      item.append(label)
      const keys = row.action?.keys ?? (row.create && !creating ? ['Ctrl Enter'] : [])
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
    results.replaceChildren(items)
    // A new name or no result needs no room for a preview.
    if (!palette) $('#excerpt').hidden = !rows.some((row) => row.hit)
    if (undecided && !move) {
      index = -1
      input.removeAttribute('aria-activedescendant')
      drawPreview()
    } else select(move)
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
      else if (!create) enter()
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
