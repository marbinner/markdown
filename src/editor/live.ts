import {
  EditorSelection,
  Facet,
  StateEffect,
  StateField,
  type SelectionRange,
  type Text,
  type Transaction,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import type { Block, Equation, MathDraft } from '../render/render'
import { changeInfo, touches } from '../core/changes'
import { settings } from '../core/config'
import { equationsOf } from '../render/equations'
import { caretRect } from './blockText'

export const rendered = StateEffect.define<Block[]>()
export const liveMode = StateEffect.define<boolean>()

/**
 * Draws every block, also the one with the cursor and whatever the layout is.
 * For plugins that show a note without editing it.
 */
export const renderAll = Facet.define<boolean, boolean>({ combine: (on) => on.includes(true) })

/** A mouse button went down or up. The page stays as it is in between. */
export const pressed = StateEffect.define<boolean>()

export class RenderedBlock extends WidgetType {
  readonly html: string
  readonly length: number
  readonly equations: Equation[]
  constructor(html: string, length: number, equations: Equation[]) {
    super()
    this.html = html
    this.length = length
    this.equations = equations
  }
  override get estimatedHeight() {
    return 2 * settings.fontSize
  }
  override eq(other: RenderedBlock) {
    return this.length === other.length && this.html === other.html
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'live-block rendered-block'
    // Same restricted Markdown/KaTeX output used for export.
    el.innerHTML = this.html
    for (const node of el.querySelectorAll('[id]')) node.removeAttribute('id')
    // A click places the cursor. Keep the address for the links plugin.
    for (const link of el.querySelectorAll('a')) {
      link.dataset.href = link.getAttribute('href') ?? ''
      link.removeAttribute('href')
    }
    for (const img of el.querySelectorAll('img')) {
      img.draggable = false
      img.onload = () => view.requestMeasure()
    }
    return el
  }
  // The mouse works as it does on source. See pointer.ts.
  override ignoreEvent({ type }: Event) {
    const ours = ['pointerdown', 'mousedown', 'click', 'copy', 'dragover', 'dragleave', 'drop']
    return !ours.includes(type)
  }
  override coordsAt(dom: HTMLElement, pos: number) {
    return pos > 0 && pos < this.length ? caretRect(dom, pos) : null
  }
}

// A point widget follows the active display source. It is editor-only:
// speculative completions never enter the document, clipboard or exports.
class MathPreview extends WidgetType {
  readonly html: string
  readonly error: string
  /** Only something at the end is missing, so the message can wait. */
  readonly unfinished: boolean
  /** Shows the last version that worked, since the current one does not. */
  readonly stale: boolean
  constructor(html: string, { error = '', unfinished = false }: Partial<Equation>, stale = false) {
    super()
    this.html = html
    this.error = error
    this.unfinished = unfinished
    this.stale = stale
  }
  override eq(other: MathPreview) {
    return this.html === other.html && this.error === other.error && this.stale === other.stale
  }
  toDOM() {
    const el = document.createElement('div')
    el.className = 'live-block math-preview'
    el.setAttribute('aria-label', 'Equation preview')
    el.append(document.createElement('div'))
    this.updateDOM(el)
    return el
  }
  // A new message appears after a pause. Keep one that stays the same.
  override updateDOM(el: HTMLElement) {
    const [formula, message] = el.children
    formula.innerHTML = this.html
    formula.classList.toggle('stale', this.stale)
    if (message?.textContent === this.error && !this.unfinished) return true
    message?.remove()
    if (this.error) {
      const error = document.createElement('div')
      error.className = 'math-message'
      error.textContent = this.error
      el.append(error)
    }
    return true
  }
}

function replacements(doc: Text, blocks: Block[]) {
  const ranges = []
  for (const block of blocks) {
    const { line, endLine, html, math } = block
    if (!endLine || endLine <= line || endLine > doc.lines || !html.trim()) continue
    const from = doc.line(line + 1).from
    // Markdown-it includes trailing blank lines on some lists. They remain
    // editable separators between blocks, even when the list is rendered.
    let last = endLine
    while (!math?.open && last > line + 1 && !doc.line(last).text.trim()) last--
    const to = doc.line(last).to
    if (to <= from) continue
    const widget = new RenderedBlock(html, to - from, equationsOf(block))
    ranges.push(Decoration.replace({ block: true, widget }).range(from, to))
  }
  return Decoration.set(ranges)
}

type LiveState = {
  /** The layout asks for live view. */
  live: boolean
  /** Blocks are drawn, in live view or because of `renderAll`. */
  enabled: boolean
  whole: boolean
  all: DecorationSet | null
  visible: DecorationSet
  preview: DecorationSet
  draft?: MathDraft
  /** The note has changed since its last render. */
  pending: boolean
  /** The selection from before the button went down, which still decides what is source. */
  pressed?: EditorSelection
}

// Only extend a newly typed opener through lines inserted into it. Existing
// paragraphs and the next equation's opener belong to the rest of the note.
function editDraft(tr: Transaction, draft: MathDraft | undefined, first: number, last: number) {
  const doc = tr.newDoc
  const { head } = tr.newSelection.main
  const typed = tr.isUserEvent('input') || tr.isUserEvent('delete')
  if (draft) {
    const before = tr.startState.doc
    const from = before.line(draft.line + 1).from
    const to = before.line(draft.endLine).to
    const start = tr.changes.mapPos(from, 1)
    const end = tr.changes.mapPos(to, 1)
    // A change elsewhere, such as a ticked task, only moves the one being written.
    if ((last < from || first > to) && head >= start && head <= end)
      return { line: doc.lineAt(start).number - 1, endLine: doc.lineAt(end).number }
    if (typed && first >= from && last <= to) {
      if (end - from > 4096) return
      const text = doc.sliceString(from, end).trimStart()
      if (text.startsWith('$$') && !/\$\$[ \t]*$/m.test(text.slice(2)))
        return { line: draft.line, endLine: doc.lineAt(end).number }
      return
    }
  }
  // Enter before an existing opener also lands on a line containing just $$.
  const line = doc.lineAt(head)
  if (tr.isUserEvent('input') && head === line.to && /^ {0,3}\$\$$/.test(line.text))
    return { line: line.number - 1, endLine: line.number }
  return undefined
}

/** Where to add something below a line. */
export function below(doc: Text, end: number) {
  // Keep the newline on the editable line. A block widget after its
  // last character can swallow that break when CodeMirror reads input.
  return end < doc.length ? { at: end + 1, side: -1 } : { at: end, side: 1 }
}

// Draw the equation around the caret below its source.
function equationPreview(
  doc: Text,
  blocks: DecorationSet,
  { anchor, head }: SelectionRange,
  previous: DecorationSet,
) {
  let preview = Decoration.none
  blocks.between(Math.max(head - 1, 0), head, (from, _to, { spec }) => {
    const block = spec.widget as RenderedBlock
    const first = doc.lineAt(from).number
    // Vim selects what it is about to change, so a selection counts, too.
    const equation = block.equations.find(({ line, endLine, open }) =>
      [anchor, head].every((at) => {
        const { number, length } = doc.lineAt(at)
        const offset = number - first
        return offset >= line && (offset < endLine || (open && offset === endLine && !length))
      }),
    )
    if (!equation) return
    const { at, side } = below(doc, Math.max(doc.line(first + equation.endLine - 1).to, head))
    let html = equation.preview ?? block.html
    let stale = false
    if (!html) {
      // Leave the last version that worked, so that the text below stays.
      const last = previous.iter()
      if (last.value && last.from === at) html = (last.value.spec.widget as MathPreview).html
      stale = !!html
    }
    if (!html && !equation.error) return
    const widget = new MathPreview(html, equation, stale)
    preview = Decoration.set([Decoration.widget({ block: true, side, widget }).range(at)])
  })
  return preview
}

// Block replacements must be supplied directly by editor state so that
// CodeMirror can measure variable-height equations before drawing the viewport.
export const liveBlocks = StateField.define<LiveState>({
  create(state) {
    const live = settings.layout === 'live'
    const whole = state.facet(renderAll)
    return {
      live,
      enabled: live || whole,
      whole,
      all: null,
      visible: Decoration.none,
      preview: Decoration.none,
      pending: false,
    }
  },
  update(value, tr) {
    let { live, all, draft, pending, pressed: held } = value
    if (tr.docChanged) {
      pending = true
      held = held?.map(tr.changes)
      // Only check blocks near the edit. CodeMirror can shift the rest of the
      // rendered document without visiting every block on each keystroke.
      const { from: first, to: last, ranges } = changeInfo(tr)
      draft = editDraft(tr, draft, first, last)
      if (all)
        all = all
          .update({
            filterFrom: first,
            filterTo: last,
            filter: (start, end) => !touches(ranges, start, end),
          })
          .map(tr.changes)
    }
    for (const effect of tr.effects) {
      if (effect.is(rendered)) {
        all = replacements(tr.newDoc, effect.value)
        pending = false
      }
      if (effect.is(liveMode)) {
        live = effect.value
        held = undefined
      }
      if (effect.is(pressed)) held = effect.value ? tr.startState.selection : undefined
    }
    const whole = tr.state.facet(renderAll)
    const enabled = live || whole
    const moved = held !== value.pressed || (!held && tr.selection)
    const switched = live !== value.live || whole !== value.whole
    if (!tr.docChanged && all === value.all && !switched && (!enabled || !moved)) return value
    const selected = (held ?? tr.newSelection).ranges
    let visible = (enabled && all) || Decoration.none
    if (!whole)
      visible = visible.update({
        filterFrom: selected[0].from,
        filterTo: selected[selected.length - 1].to,
        filter: (start, end) => !touches(selected, start, end),
      })
    let preview = Decoration.none
    if (enabled && !whole && all && selected.length === 1)
      // The edited block is gone until its render arrives. Keep what is there.
      preview = pending
        ? value.preview.map(tr.changes)
        : equationPreview(tr.newDoc, all, selected[0], value.preview)
    return { live, enabled, whole, all, visible, preview, draft, pending, pressed: held }
  },
  provide: (field) => [
    EditorView.decorations.from(field, (s) => s.visible),
    EditorView.decorations.from(field, (s) => s.preview),
    EditorView.domEventHandlers({
      beforeinput(event, view) {
        // Browsers can split one multiline insertion into several DOM edits.
        // Reading those back across adjacent block widgets loses line breaks.
        const { state } = view
        if (
          event.inputType !== 'insertText' ||
          !event.data ||
          !/[\r\n]/.test(event.data) ||
          !event.cancelable ||
          event.isComposing ||
          state.readOnly ||
          !state.field(field).enabled
        )
          return false
        view.dispatch({
          ...state.replaceSelection(event.data),
          userEvent: 'input.type',
          scrollIntoView: true,
        })
        return true
      },
    }),
  ],
})
