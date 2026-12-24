import { Compartment, EditorState, Prec, Transaction, type Extension } from '@codemirror/state'
import {
  EditorView,
  keymap,
  drawSelection,
  dropCursor,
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
  redo,
} from '@codemirror/commands'
import { deleteMarkupBackward, markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting, bracketMatching } from '@codemirror/language'
import { openSearchPanel, searchKeymap } from '@codemirror/search'
import { languages } from './languages'
import { tags } from '@lezer/highlight'
import { CodeMirror, vim, getCM, Vim } from '@replit/codemirror-vim'
import { diff } from '@codemirror/merge'
import { completion } from './completion'
import { find } from './find'
import { imageLabels, imagePreviews } from './images'
import { liveBlocks, liveMode } from './live'
import { enter, newLineAction, openLine } from './newLine'
import { pointer } from './pointer'
import { room } from './room'
import { MarkdownView } from './view'
import { pressAgain } from './vim'
import { plainMessages } from './vimMessages'
import { editorPosition } from '../core/editorContext'
import { documentChange } from '../core/changes'
import { editorEvents } from '../core/events'
import { settings } from '../core/config'
import { aliases, exNames, exPrefixes, normalKeys } from '../core/commands'
import { lineFeeds, type Note } from '../notebook/notebook'

class BlockNumber extends GutterMarker {
  readonly label: string
  constructor(label: string) {
    super()
    this.label = label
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

interface Actions {
  path: () => string
  change: (text: string, transactions: readonly Transaction[]) => void
  cursor: (head: number, line: number, column: number) => void
  command: (name: string, arg?: string) => void
  mode: (mode: string) => void
}

/** Where a new text comes from. Going back to a version counts like typing it. */
type Replacement = 'agent' | 'external' | 'version'

export function editor(parent: HTMLElement, note: Note, actions: Actions) {
  const vimMode = new Compartment(),
    wrapping = new Compartment(),
    gutter = new Compartment(),
    plugins = new Compartment()
  const suggestions = completion()
  let pluginExtensions: Extension = []
  let enabled = settings.vim
  const invitation = document.createElement('span')
  /** What some empty notes say instead, by path. */
  const invitations = new Map<string, string>()
  const wrap = () => (!settings.wrap ? [] : EditorView.lineWrapping)
  function numbers() {
    if (settings.lineNumbers === 'off') return []
    function formatNumber(n: number, state: EditorState) {
      const current = state.doc.lineAt(state.selection.main.head).number
      // Distances only help Vim, where they count for jumps such as 5j.
      const relative = enabled && settings.lineNumbers === 'relative'
      return String(relative && n !== current ? Math.abs(n - current) : n)
    }
    return [
      lineNumberWidgetMarker.of(
        (view, _widget, block) =>
          new BlockNumber(
            // Widgets that replace no text have no number.
            block.length ? formatNumber(view.state.doc.lineAt(block.from).number, view.state) : '',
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
    const created = EditorState.create({
      doc: n.text,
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
        suggestions.extension,
        find,
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          { key: 'Mod-Shift-z', run: redo }, // Missing on Windows
          ...searchKeymap,
          indentWithTab,
        ]),
        Prec.high(
          keymap.of([
            {
              key: 'Enter',
              run: pressAgain('Enter', enter),
            },
            { key: 'Backspace', run: pressAgain('Backspace', deleteMarkupBackward) },
          ]),
        ),
        markdown({
          base: markdownLanguage,
          addKeymap: true,
          completeHTMLTags: false,
          codeLanguages: languages,
        }),
        syntaxHighlighting(style),
        liveBlocks,
        imageLabels,
        imagePreviews,
        pointer,
        room,
        dropCursor(),
        plugins.of(pluginExtensions),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorView.contentAttributes.of({
          'aria-label': 'Markdown editor',
          spellcheck: 'false',
          autocapitalize: 'off',
        }),
        wrapping.of(wrap()),
        placeholder(() => invitation),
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
    // Move the cursor there, so that it follows the same rules as later. Earlier
    // versions could leave it inside the data of an image.
    return created.update({
      selection: { anchor: Math.min(n.cursor, created.doc.length) },
      annotations: Transaction.addToHistory.of(false),
    }).state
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
  function invite() {
    invitation.textContent =
      mode === 'normal'
        ? 'Press i to write…'
        : (invitations.get(actions.path()) ?? 'Write your note here…')
  }
  function setMode(next: string) {
    if (mode === next) return
    mode = next
    invite()
    actions.mode(next)
    editorEvents.publish({ type: 'mode.changed', path: actions.path(), mode })
  }
  function attach(opened = true) {
    setMode(enabled ? 'normal' : 'text')
    const cm = getCM(view)
    if (cm) plainMessages(cm)
    invite()
    cm?.on('vim-mode-change', ({ mode, subMode }: { mode: string; subMode?: string }) =>
      setMode(subMode === 'blockwise' ? 'visual block' : mode),
    )
    report(view.state, opened)
  }
  attach()
  for (const name of exNames) {
    Vim.defineEx(name, exPrefixes[name] ?? name, (cm, params) => {
      // The agent reads the selection, which Vim gives up for every command.
      const selected = /^\s*'<,'>/.test(params.input ?? '')
      if (selected && /^(agent|checkproof|feedback)$/.test(name))
        for (const key of 'gv') Vim.handleKey(cm, key, 'mapping')
      queueMicrotask(() => actions.command(aliases[name] ?? name, params.argString?.trim() || undefined))
    })
  }
  CodeMirror.commands.newlineAndIndentContinueComment = openLine
  Vim.defineAction('newLineAndEnterInsertMode', newLineAction)
  // @ts-expect-error The built-in Space motion has no context. Remove it before mapping a leader.
  Vim.unmap('<Space>')
  // With a selection, Vim would take the letters after an unknown Space for its
  // own, such as `p`, which replaces the text. An action also keeps the selection.
  Vim.defineAction('runCommand', (_cm, args) => {
    const { name } = args as unknown as { name: string }
    queueMicrotask(() => actions.command(aliases[name] ?? name))
  })
  let mapped: string[] = []
  function mapKeys() {
    for (const keys of mapped) for (const mode of ['normal', 'visual']) Vim.unmap(keys, mode)
    mapped = []
    for (const [name, key] of Object.entries(settings.keys)) {
      if (!key) continue
      const keys = '<Space>' + key
      Vim.map(keys, ':' + name + '<CR>', 'normal')
      Vim.mapCommand(keys, 'action', 'runCommand', { name }, { context: 'visual' })
      mapped.push(keys)
    }
  }
  mapKeys()
  for (const [key, id] of normalKeys) Vim.map(key, ':' + id + '<CR>', 'normal')
  // Vim keeps one jump list for all notes. A jump past the end of the next note
  // throws, and the key that was pressed is typed into the text instead. Vim
  // skips jumps without a position, so clear them before leaving a note.
  function forgetJumps() {
    for (const mark of Object.values(getCM(view)?.marks ?? {})) mark.offset = null
  }
  // Cache only recent CodeMirror states. The note map remains
  // authoritative if sync, another tab, or a tool edited an inactive buffer.
  type Buffer = { state: EditorState; scroll: ReturnType<EditorView['scrollSnapshot']> }
  const buffers = new Map<string, Buffer>()
  function remember(path: string) {
    buffers.delete(path)
    // An open command line would come back empty, and take no keys.
    const cm = getCM(view)
    if (cm?.state.dialog) {
      cm.state.dialog = null
      CodeMirror.signal(cm, 'dialog')
    }
    buffers.set(path, { state: view.state, scroll: view.scrollSnapshot() })
    if (buffers.size > 16) buffers.delete(buffers.keys().next().value!)
  }
  function replacing(before: string, next: string, origin: Replacement) {
    // Keep disjoint edits separate so untouched selections map through them.
    const changes = diff(before, next, { timeout: 25 }).map(({ fromA, toA, fromB, toB }) => ({
      from: fromA,
      to: toA,
      insert: next.slice(fromB, toB),
    }))
    return {
      changes,
      annotations: [
        isolateHistory.of('full'),
        Transaction.userEvent.of(origin),
        Transaction.addToHistory.of(origin !== 'external'),
      ],
    }
  }
  function replaceText(text: string, origin: Replacement = 'agent') {
    const before = view.state.doc.toString(),
      next = lineFeeds(text)
    if (before !== next) view.dispatch(replacing(before, next, origin))
  }
  /** Change a note that is not open, so that undo works once it is open again. */
  function replaceKept(path: string, before: string | undefined, text: string) {
    const buffer = buffers.get(path)
    if (!buffer || buffer.state.doc.toString() !== before) return
    const { state, changes } = buffer.state.update(replacing(before, lineFeeds(text), 'agent'))
    buffers.set(path, { state, scroll: buffer.scroll.map(changes) ?? buffer.scroll })
  }
  /** Let someone write below the end of the note right away, with a blank line between. */
  function writeOn() {
    const { doc, readOnly } = view.state
    if (readOnly) return
    const cm = getCM(view)
    if (cm?.state.vim?.visualMode) Vim.handleKey(cm, '<Esc>', 'user')
    const text = doc.toString()
    const [end] = /\s*$/.exec(text)!
    const insert = text.trim() ? '\n'.repeat(Math.max(0, 3 - end.split('\n').length)) : ''
    view.dispatch({
      changes: { from: doc.length, insert },
      selection: { anchor: doc.length + insert.length },
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
    })
    if (cm?.state.vim && !cm.state.vim.insertMode) Vim.handleKey(cm, 'A', 'user')
    view.focus()
    // After a click in a window that has just closed, the cursor of the browser can
    // still be over there, and typed words would get lost.
    const cursor = document.getSelection()
    if (!cursor || view.contentDOM.contains(cursor.anchorNode)) return
    const { node, offset } = view.domAtPos(view.state.selection.main.head)
    cursor.collapse(node, offset)
  }
  /** Let someone write at the cursor again, as before they left the note. */
  function goOn() {
    const cm = getCM(view)
    if (cm?.state.vim && !cm.state.vim.insertMode) Vim.handleKey(cm, 'i', 'user')
  }
  return {
    view,
    position,
    remember,
    writeOn,
    goOn,
    /** Say something else in a note while it is empty. */
    invite(path: string, text: string) {
      invitations.set(path, text)
      invite()
      return () => {
        invitations.delete(path)
        invite()
      }
    },
    replaceText,
    replaceKept,
    complete: suggestions.add,
    findText() {
      const cm = getCM(view)
      // Vim marks what it finds in the source, which may not show at all.
      if (!cm || view.state.readOnly) return openSearchPanel(view)
      if (cm.state.vim?.insertMode) Vim.handleKey(cm, '<Esc>', 'user')
      return Vim.handleKey(cm, '/', 'user')
    },
    forget: (path: string) => buffers.delete(path),
    move(from: string, to: string) {
      const buffer = buffers.get(from)
      buffers.delete(from)
      if (buffer) buffers.set(to, buffer)
    },
    extend(extensions: Extension) {
      // Throws if the extensions don't fit together. Keep the last ones that did.
      view.dispatch({ effects: plugins.reconfigure(extensions) })
      pluginExtensions = extensions
    },
    load(n: Note) {
      forgetJumps()
      const cached = buffers.get(n.path)
      buffers.delete(n.path)
      const reuse = cached && cached.state.doc.toString() === lineFeeds(n.text)
      if (cached && reuse) {
        const effects = [
          wrapping.reconfigure(wrap()),
          gutter.reconfigure(numbers()),
          vimMode.reconfigure(vimKeys()),
          plugins.reconfigure(pluginExtensions),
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
      if (changed) {
        forgetJumps()
        effects.push(vimMode.reconfigure(vimKeys()))
      }
      view.dispatch({ effects })
      if (changed) attach(false)
      mapKeys()
    },
  }
}
