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
import { openSearchPanel, searchKeymap } from '@codemirror/search'
import { noteLinks } from './links'
import { languages } from './languages'
import { tags } from '@lezer/highlight'
import { vim, getCM, Vim } from '@replit/codemirror-vim'
import { diff } from '@codemirror/merge'
import { liveBlocks, MarkdownView, liveMode, MathPreview } from './live'
import { inlineMath } from './inlineMath'
import { editorPosition } from './editorContext'
import { documentChange } from './changes'
import { editorEvents } from './events'
import { settings } from './config'
import { aliases, exNames, exPrefixes } from './commands'
import { lineFeeds, type Note } from './notebook'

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
  { tag: [tags.keyword, tags.controlKeyword, tags.modifier], color: 'var(--math)' },
  { tag: [tags.string, tags.regexp], color: 'var(--accent)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--code)' },
  {
    tag: [tags.function(tags.variableName), tags.typeName, tags.className, tags.tagName],
    color: 'var(--blue)',
  },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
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
  path: () => string
  list: () => Note[]
  change: (text: string, transactions: readonly Transaction[]) => void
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
          new BlockNumber(
            _widget instanceof MathPreview
              ? ''
              : formatNumber(view.state.doc.lineAt(block.from).number, view.state),
          ),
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
      selection: { anchor: Math.min(n.cursor, lineFeeds(n.text).length) },
      extensions: [
        EditorState.allowMultipleSelections.of(true),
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
        markdown({
          base: markdownLanguage,
          addKeymap: true,
          completeHTMLTags: false,
          codeLanguages: languages,
        }),
        noteLinks(actions.path, actions.list),
        syntaxHighlighting(style),
        decorateMath,
        liveBlocks,
        inlineMath,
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
          if (u.docChanged) {
            const changes = u.transactions
              .filter((tr) => tr.docChanged)
              .map((tr) => documentChange(actions.path(), tr))
            // Agent and external replacements already have a persistence transaction.
            if (changes.some(({ origin }) => origin !== 'agent' && origin !== 'external'))
              actions.change(u.state.doc.toString(), u.transactions)
            for (const change of changes) editorEvents.publish(change)
          }
          if (u.docChanged || !u.state.selection.eq(u.startState.selection)) report(u.state)
        }),
      ],
    })
  }
  const view = new MarkdownView({ state: state(note), parent })
  let mode = ''
  function position() {
    const vim = getCM(view)?.state.vim
    return editorPosition(view.state, actions.path(), mode, vim?.visualMode ? vim.sel?.head : undefined)
  }
  function report(state: EditorState, opened = false) {
    const pos = position()
    actions.cursor(state.selection.main.head, pos.line, pos.column)
    if (!opened) editorEvents.publish({ type: 'selection.changed', ...pos })
  }
  function setMode(next: string) {
    if (mode === next) return
    mode = next
    actions.mode(next)
    editorEvents.publish({ type: 'mode.changed', path: actions.path(), mode })
  }
  function attach(opened = true) {
    setMode(enabled ? 'normal' : 'text')
    getCM(view)?.on('vim-mode-change', ({ mode, subMode }: { mode: string; subMode?: string }) =>
      setMode(subMode === 'blockwise' ? 'visual block' : mode),
    )
    report(view.state, opened)
  }
  attach()
  for (const name of exNames) {
    Vim.defineEx(name, exPrefixes[name] ?? name, (_cm, params) =>
      queueMicrotask(() =>
        actions.command(aliases[name] ?? name, params.argString?.trim() || undefined),
      ),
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
  // Cache only recent CodeMirror states. The note map remains
  // authoritative if sync, another tab, or a tool edited an inactive buffer.
  type Buffer = { state: EditorState; scroll: ReturnType<EditorView['scrollSnapshot']> }
  const buffers = new Map<string, Buffer>()
  function remember(path: string) {
    buffers.delete(path)
    buffers.set(path, { state: view.state, scroll: view.scrollSnapshot() })
    if (buffers.size > 16) buffers.delete(buffers.keys().next().value!)
  }
  function replaceText(text: string, origin: 'agent' | 'external' = 'agent') {
    const before = view.state.doc.toString(),
      next = lineFeeds(text)
    if (before === next) return
    // Keep disjoint edits separate so untouched selections map through them.
    const changes = diff(before, next, { timeout: 25 }).map(({ fromA, toA, fromB, toB }) => ({
      from: fromA,
      to: toA,
      insert: next.slice(fromB, toB),
    }))
    view.dispatch({
      changes,
      annotations: [
        isolateHistory.of('full'),
        Transaction.userEvent.of(origin),
        Transaction.addToHistory.of(origin === 'agent'),
      ],
    })
  }
  return {
    view,
    position,
    remember,
    replaceText,
    findText() {
      const cm = getCM(view)
      if (!cm) return openSearchPanel(view)
      if (cm.state.vim?.insertMode) Vim.handleKey(cm, '<Esc>', 'user')
      return Vim.handleKey(cm, '/', 'user')
    },
    forget: (path: string) => buffers.delete(path),
    load(n: Note) {
      const cached = buffers.get(n.path)
      buffers.delete(n.path)
      const reuse = cached && cached.state.doc.toString() === lineFeeds(n.text)
      if (cached && reuse) {
        const effects = [
          wrapping.reconfigure(wrap()),
          gutter.reconfigure(numbers()),
          vimMode.reconfigure(vimKeys()),
          liveMode.of(settings.layout === 'live'),
        ]
        view.setState(cached.state.update({ effects }).state)
        attach()
        view.dispatch({ effects: cached.scroll })
      } else {
        view.setState(state(n))
        attach()
        view.dispatch({
          effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }),
        })
      }
    },
    reconfigure() {
      const changed = enabled !== settings.vim
      enabled = settings.vim
      const effects = [wrapping.reconfigure(wrap()), gutter.reconfigure(numbers())]
      if (changed) effects.push(vimMode.reconfigure(vimKeys()))
      view.dispatch({ effects })
      if (changed) attach(false)
      mapKeys()
    },
  }
}
