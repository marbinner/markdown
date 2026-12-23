import {
  EditorSelection,
  EditorState,
  StateField,
  type Range,
  type SelectionRange,
  type Text,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { CodeMirror, getCM } from '@replit/codemirror-vim'
import { imageSize, isShown } from '../render/images'
import { below, liveBlocks } from './live'

// The data of an embedded image is a wall of letters. Show a short label in its
// place. The cursor and every edit treat it as one character.

const imageStart = /data:image\/([\w.+-]+);base64,/g
// Look for the end and not for the data, which can be too long for one match.
const dataEnd = /[^\w+/]/g
function* imageData(text: string) {
  for (const { index, 0: start, 1: type } of text.matchAll(imageStart)) {
    const from = index + start.length
    dataEnd.lastIndex = from
    const length = (dataEnd.exec(text)?.index ?? text.length) - from
    if (length < 64) continue
    const end = from + length
    const padding = text.startsWith('==', end) ? 2 : text.startsWith('=', end) ? 1 : 0
    yield { from: index, to: end + padding, type, length }
  }
}
const names: Record<string, string> = { webp: 'WebP', 'svg+xml': 'SVG' }

function describe(type: string, length: number) {
  const size = (length * 3) / 4 / 1000
  const name = names[type] ?? type.toUpperCase()
  return `${name}, ${size < 1000 ? Math.ceil(size) + ' KB' : (size / 1000).toFixed(1) + ' MB'}`
}

class Label extends WidgetType {
  readonly text: string
  constructor(text: string) {
    super()
    this.text = text
  }
  override eq(other: Label) {
    return this.text === other.text
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-image-data'
    el.textContent = this.text
    return el
  }
  override ignoreEvent() {
    return false
  }
}

function labels(doc: Text, from: number, to: number) {
  const found: Range<Decoration>[] = []
  let at = from
  for (const text of doc.iterRange(from, to)) {
    if (text.length > 64)
      for (const { from, to, type, length } of imageData(text)) {
        const widget = new Label(describe(type, length))
        found.push(Decoration.replace({ widget }).range(at + from, at + to))
      }
    at += text.length
  }
  return found
}

const images = StateField.define<DecorationSet>({
  create: ({ doc }) => Decoration.set(labels(doc, 0, doc.length)),
  update(value, tr) {
    if (!tr.docChanged) return value
    const doc = tr.newDoc
    value = value.map(tr.changes)
    let done = -1
    tr.changes.iterChangedRanges((_from, _to, start, end) => {
      if (end <= done) return
      const from = doc.lineAt(start).from
      done = doc.lineAt(end).to
      value = value.update({
        filterFrom: from,
        filterTo: done,
        filter: () => false,
        add: labels(doc, from, done),
      })
    })
    return value
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
})

/** The image with a place somewhere in its data. */
function around(state: EditorState, pos: number) {
  let found: { from: number; to: number } | undefined
  state.field(images).between(pos, pos, (from, to) => {
    if (from < pos && pos < to) found = { from, to }
  })
  return found
}

/** Move a selection out of the data. Where it goes depends on where it was. */
function outside(state: EditorState, { anchor, head }: SelectionRange, before: SelectionRange) {
  const start = around(state, anchor)
  const end = around(state, head)
  if (anchor < head) {
    // Vim adds one to include the character that it is on. If that was the
    // image already, continue with the next one.
    const on = !before.empty && before.head === end?.to && head > end.from + 1
    const next = end && (on ? Math.min(end.to + 1, state.doc.lineAt(end.to).to) : end.to)
    return EditorSelection.range(start?.from ?? anchor, next ?? head)
  }
  const next = end && (before.head === end.from ? end.to : end.from)
  return EditorSelection.range(anchor === head ? (next ?? head) : (start?.to ?? anchor), next ?? head)
}

const wholeSelections = EditorState.transactionFilter.of((tr) => {
  const { startState: state, selection } = tr
  if (tr.docChanged || !selection || !state.field(images).size) return tr
  const inside = ({ anchor, head }: SelectionRange) => around(state, anchor) || around(state, head)
  if (!selection.ranges.some(inside)) return tr
  const before = state.selection
  const ranges = selection.ranges.map((range, i) =>
    inside(range) ? outside(state, range, before.ranges[i] ?? before.main) : range,
  )
  return [tr, { selection: EditorSelection.create(ranges, selection.mainIndex) }]
})

// Vim's cursor is on a character, and its selection ends after that.
const cursorOf = ({ anchor, head }: SelectionRange) => (anchor < head ? head - 1 : head)
const imageAt = (state: EditorState, pos: number) => around(state, pos) ?? around(state, pos + 1)

// Vim keeps a selection of its own while it is in visual mode.
const vimSelection = EditorView.updateListener.of(({ view, state, selectionSet }) => {
  const cm = selectionSet && state.field(images).size ? getCM(view) : null
  const vim = cm?.state.vim
  if (!cm || !vim?.visualMode || vim.visualLine || vim.visualBlock) return
  const at = cursorOf(state.selection.main)
  vim.sel.head = cm.posFromIndex(imageAt(state, at)?.from ?? at)
})

// An operator selects what it is about to change, and then goes on with the
// range that it asked for. Tell it what it got.
const { setSelections } = CodeMirror.prototype
CodeMirror.prototype.setSelections = function (ranges, main) {
  setSelections.call(this, ranges, main)
  const { state } = this.cm6
  if (!state.field(images, false)?.size) return
  state.selection.ranges.forEach(({ anchor, head }, i) => {
    if (ranges[i])
      Object.assign(ranges[i], { anchor: this.posFromIndex(anchor), head: this.posFromIndex(head) })
  })
}

const underCursor = Decoration.mark({ class: 'cm-on-image', inclusive: true })
const highlight = EditorView.decorations.compute([images, 'selection'], (state) =>
  Decoration.set(
    state.selection.ranges.flatMap((range) => {
      const image = imageAt(state, cursorOf(range))
      return image ? underCursor.range(image.from, image.to) : []
    }),
  ),
)

// Vim's r or a replacement for every match would break the image without a trace.
const wholeEdits = EditorState.changeFilter.of((tr) => {
  const value = tr.startState.field(images)
  if (!value.size || !(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return true
  const kept: number[] = []
  tr.changes.iterChangedRanges((from, to) =>
    value.between(from, to, (start, end) => {
      const partly = from < end && to > start && (from > start || to < end)
      if (partly && kept.at(-1) !== end) kept.push(start, end)
    }),
  )
  return kept.length ? kept : true
})

// The same goes for its ~ and gU, which change the case of everything they cover.
const sameCase = EditorState.transactionFilter.of((tr) => {
  const { doc } = tr.startState
  const value = tr.startState.field(images)
  if (!value.size || !tr.isUserEvent('input')) return tr
  const changes: { from: number; to: number; insert: string }[] = []
  tr.changes.iterChanges((from, to, start, _end, inserted) => {
    if (inserted.length !== to - from) return
    value.between(from, to, (at, end) => {
      if (at < from || end > to) return
      const before = doc.sliceString(at, end)
      const after = inserted.sliceString(at - from, end - from)
      if (after !== before && after.toLowerCase() === before.toLowerCase())
        changes.push({ from: start + at - from, to: start + end - from, insert: before })
    })
  })
  return changes.length ? [tr, { changes, sequential: true }] : tr
})

const theme = EditorView.baseTheme({
  '.cm-image-data': {
    padding: '1px 6px',
    borderRadius: '4px',
    // The selection is drawn below the text and has to show through.
    background: 'color-mix(in srgb, var(--muted) 14%, transparent)',
    color: 'var(--muted)',
    fontSize: '0.86em',
    whiteSpace: 'nowrap',
  },
  // Vim draws its cursor on a single letter.
  '&.cm-focused:has(.cm-on-image) .cm-fat-cursor.cm-cursor-primary': { display: 'none' },
  '&.cm-focused:has(.cm-fat-cursor) .cm-on-image .cm-image-data': {
    background: 'var(--accent)',
    color: 'var(--bg)',
  },
})

/** Labels for the data of embedded images. */
export const imageLabels = [
  images,
  wholeSelections,
  wholeEdits,
  sameCase,
  vimSelection,
  highlight,
  theme,
]

class Picture extends WidgetType {
  readonly src: string
  readonly width?: number
  constructor(src: string, width?: number) {
    super()
    this.src = src
    this.width = width
  }
  override eq(other: Picture) {
    return this.width === other.width && this.src === other.src
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'live-block image-preview'
    const img = document.createElement('img')
    img.alt = ''
    img.draggable = false
    img.onload = () => view.requestMeasure()
    el.append(img)
    this.updateDOM(el)
    return el
  }
  // Keep the image while its width is typed. Loading it again could flicker.
  override updateDOM(el: HTMLElement) {
    const img = el.querySelector('img')!
    if (img.src !== this.src) img.src = this.src
    if (this.width) img.width = this.width
    else img.removeAttribute('width')
    return true
  }
}

/** Show the images of a paragraph below it while it is edited. */
export const imagePreviews = EditorView.decorations.compute([liveBlocks, images], (state) => {
  const { enabled, visible } = state.field(liveBlocks)
  const { doc } = state
  const found: Range<Decoration>[] = []
  if (enabled)
    state.field(images).between(0, doc.length, (from, to) => {
      let rendered = false
      visible.between(from, to, () => !(rendered = true))
      if (rendered) return
      const line = doc.lineAt(from)
      const [, text] = /!\[([^\]]*)\]\($/.exec(line.text.slice(0, from - line.from)) ?? []
      const src = doc.sliceString(from, to)
      if (text === undefined || !isShown(src)) return
      const widget = new Picture(src, imageSize(text).width)
      const { at, side } = below(doc, line.to)
      found.push(Decoration.widget({ block: true, side, widget }).range(at))
    })
  return Decoration.set(found, true)
})
