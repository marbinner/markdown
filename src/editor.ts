import { Compartment, EditorState, Transaction } from '@codemirror/state'
import {
  EditorView,
  Decoration,
  ViewPlugin,
  MatchDecorator,
  keymap,
  drawSelection,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  placeholder,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting, bracketMatching } from '@codemirror/language'
import { searchKeymap } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { vim, getCM, Vim } from '@replit/codemirror-vim'
import type { Note } from './notebook'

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
  const hasVim = () => localStorage.vim !== 'off'
  const wrap = () => (localStorage.wrap === 'off' ? [] : EditorView.lineWrapping)
  function numbers() {
    return lineNumbers({
      formatNumber: (n, state) => {
        const current = state.doc.lineAt(state.selection.main.head).number
        return String(localStorage.relative === 'on' && n !== current ? Math.abs(n - current) : n)
      },
      domEventHandlers: {
        mousedown(view, line) {
          view.dispatch({ selection: { anchor: line.from } })
          view.focus()
          return true
        },
      },
    })
  }
  const vimKeys = () => (hasVim() ? vim() : [])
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
          if (u.docChanged) actions.change(u.state.doc.toString())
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
  const view = new EditorView({ state: state(note), parent })
  function attach() {
    actions.mode(hasVim() ? 'normal' : 'text')
    getCM(view)?.on('vim-mode-change', ({ mode }: { mode: string }) => actions.mode(mode))
    report(view.state)
  }
  attach()
  for (const [name, short] of [
    ['write', 'w'],
    ['quit', 'q'],
    ['wq', 'wq'],
    ['export', 'export'],
    ['edit', 'e'],
    ['notes', 'notes'],
    ['findnote', 'findnote'],
    ['grepnotes', 'grepnotes'],
    ['preview', 'preview'],
    ['zen', 'zen'],
    ['new', 'new'],
    ['versions', 'versions'],
    ['follow', 'follow'],
  ]) {
    Vim.defineEx(name, short, (_cm, params) =>
      queueMicrotask(() => actions.command(name, params.argString?.trim())),
    )
  }
  // @ts-expect-error The built-in Space motion has no context. Remove it before mapping a leader.
  Vim.unmap('<Space>')
  for (const [key, cmd] of Object.entries({
    ff: 'findnote',
    fg: 'grepnotes',
    e: 'notes',
    p: 'preview',
    z: 'zen',
    n: 'new',
    h: 'versions',
  })) {
    Vim.map('<Space>' + key, ':' + cmd + '<CR>', 'normal')
  }
  Vim.map('gf', ':follow<CR>', 'normal')
  return {
    view,
    load(n: Note) {
      view.setState(state(n))
      attach()
      view.dispatch({
        effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }),
      })
    },
    toggle() {
      localStorage.vim = hasVim() ? 'off' : 'on'
      view.dispatch({ effects: vimMode.reconfigure(vimKeys()) })
      attach()
      view.focus()
    },
    reconfigure() {
      view.dispatch({ effects: [wrapping.reconfigure(wrap()), gutter.reconfigure(numbers())] })
    },
  }
}
