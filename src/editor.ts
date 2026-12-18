import { Compartment, EditorState, Transaction } from '@codemirror/state'
import {
  EditorView,
  Decoration,
  ViewPlugin,
  MatchDecorator,
  keymap,
  drawSelection,
  lineNumbers,
  GutterMarker,
  lineNumberWidgetMarker,
  highlightActiveLine,
  highlightActiveLineGutter,
  placeholder,
} from '@codemirror/view'
import {
  defaultKeymap,
  isolateHistory,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting, bracketMatching } from '@codemirror/language'
import { searchKeymap } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { vim, getCM, Vim } from '@replit/codemirror-vim'
import { liveBlocks, MarkdownView } from './live'
import { settings } from './config'
import { aliases, exNames, exPrefixes } from './commands'
import type { Note } from './notebook'

class BlockNumber extends GutterMarker {
  constructor(readonly label: string) {
    super()
  }
  override eq(other: BlockNumber) {
    return this.label === other.label
  }
  override toDOM() {
    return document.createTextNode(this.label)
  }
}

const style = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--accent)', fontWeight: '700' },
  { tag: tags.strong, color: 'var(--heading)', fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: [tags.link, tags.url], color: 'var(--blue)' },
  { tag: tags.monospace, color: 'var(--code)' },
  { tag: tags.quote, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.list, color: 'var(--text)' },
  { tag: tags.processingInstruction, color: 'var(--accent)' },
])
const maths = new MatchDecorator({
  regexp: /\$\$|\$[^$\n]+\$|\\[a-zA-Z]+|\\[()[\]]/g,
  decoration: (match) => Decoration.mark({ class: match[0] === '$$' ? 'math-delimiter' : 'math' }),
})
const decorateMath = ViewPlugin.define(
  (view) => ({
    set: maths.createDeco(view),
    update(u) {
      this.set = maths.updateDeco(u, this.set)
    },
  }),
  { decorations: (p) => p.set },
)

interface Actions {
  change: (text: string) => void
  cursor: (head: number, line: number, column: number) => void
  command: (name: string, arg?: string) => void
  mode: (mode: string) => void
}

export function editor(parent: HTMLElement, note: Note, actions: Actions) {
  const vimMode = new Compartment(),
    wrapping = new Compartment(),
    gutter = new Compartment()
  let enabled = settings.vim
  const wrap = () => (!settings.wrap ? [] : EditorView.lineWrapping)
  function numbers() {
    if (settings.lineNumbers === 'off') return []
    function formatNumber(n: number, state: EditorState) {
      const current = state.doc.lineAt(state.selection.main.head).number
      return String(settings.lineNumbers === 'relative' && n !== current ? Math.abs(n - current) : n)
    }
    return [
      lineNumberWidgetMarker.of(
        (view, _widget, block) =>
          new BlockNumber(formatNumber(view.state.doc.lineAt(block.from).number, view.state)),
      ),
      lineNumbers({
        formatNumber,
        domEventHandlers: {
          mousedown(view, line) {
            view.dispatch({ selection: { anchor: line.from } })
            view.focus()
            return true
          },
        },
      }),
    ]
  }
  const vimKeys = () => (enabled ? vim() : [])
  function state(n: Note) {
    return EditorState.create({
      doc: n.text,
      selection: { anchor: Math.min(n.cursor, n.text.replace(/\r\n/g, '\n').length) },
      extensions: [
        vimMode.of(vimKeys()),
        gutter.of(numbers()),
        history({ newGroupDelay: 2000 }),
        // A redundant selection after Vim's change operator otherwise splits undo in two.
        EditorState.transactionExtender.of((tr) =>
          !tr.docChanged && tr.selection?.eq(tr.startState.selection)
            ? { annotations: Transaction.addToHistory.of(false) }
            : null,
        ),
        drawSelection(),
        bracketMatching(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        markdown({ base: markdownLanguage, addKeymap: true, completeHTMLTags: false }),
        syntaxHighlighting(style),
        decorateMath,
        liveBlocks,
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorView.contentAttributes.of({
          'aria-label': 'Markdown editor',
          spellcheck: 'false',
          autocapitalize: 'off',
        }),
        wrapping.of(wrap()),
        placeholder('Write your note here…'),
        EditorView.updateListener.of((u) => {
          // Agent edits are already committed with their undo snapshot.
          if (u.docChanged && !u.transactions.some((tr) => tr.isUserEvent('agent')))
            actions.change(u.state.doc.toString())
          if (u.selectionSet || u.docChanged) report(u.state)
        }),
      ],
    })
  }
  function report(s: EditorState) {
    const head = s.selection.main.head
    const line = s.doc.lineAt(head)
    actions.cursor(head, line.number, head - line.from + 1)
  }
  const view = new MarkdownView({ state: state(note), parent })
  function attach() {
    actions.mode(enabled ? 'normal' : 'text')
    getCM(view)?.on('vim-mode-change', ({ mode }: { mode: string }) => actions.mode(mode))
    report(view.state)
  }
  attach()
  for (const name of exNames) {
    Vim.defineEx(name, exPrefixes[name] ?? name, (_cm, params) =>
      queueMicrotask(() => actions.command(aliases[name] ?? name, params.argString?.trim())),
    )
  }
  // @ts-expect-error The built-in Space motion has no context. Remove it before mapping a leader.
  Vim.unmap('<Space>')
  let visualAgent = ''
  Vim.defineAction('openAgent', () => queueMicrotask(() => actions.command('agent')))
  let mapped: string[] = []
  function mapKeys() {
    for (const key of mapped) Vim.unmap('<Space>' + key, 'normal')
    if (visualAgent) Vim.unmap(visualAgent, 'visual')
    visualAgent = settings.keys.agent && '<Space>' + settings.keys.agent
    if (visualAgent) Vim.mapCommand(visualAgent, 'action', 'openAgent', {}, { context: 'visual' })
    mapped = []
    for (const [cmd, key] of Object.entries(settings.keys)) {
      if (!key) continue
      Vim.map('<Space>' + key, ':' + cmd + '<CR>', 'normal')
      mapped.push(key)
    }
  }
  mapKeys()
  Vim.map('gf', ':follow<CR>', 'normal')
  return {
    view,
    // Keep the existing history and map the selection through one undoable edit.
    replaceText(text: string) {
      const old = view.state.doc.toString(),
        next = text.replace(/\r\n?/g, '\n')
      if (old === next) return
      let from = 0,
        suffix = 0
      while (from < old.length && old[from] === next[from]) from++
      while (
        suffix < Math.min(old.length, next.length) - from &&
        old.at(-1 - suffix) === next.at(-1 - suffix)
      )
        suffix++
      view.dispatch({
        changes: { from, to: old.length - suffix, insert: next.slice(from, next.length - suffix) },
        annotations: [isolateHistory.of('full'), Transaction.userEvent.of('agent')],
      })
    },
    load(n: Note) {
      view.setState(state(n))
      attach()
      view.dispatch({
        effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }),
      })
    },
    reconfigure() {
      const changed = enabled !== settings.vim
      enabled = settings.vim
      const effects = [wrapping.reconfigure(wrap()), gutter.reconfigure(numbers())]
      if (changed) effects.push(vimMode.reconfigure(vimKeys()))
      view.dispatch({ effects })
      if (changed) attach()
      mapKeys()
    },
  }
}
