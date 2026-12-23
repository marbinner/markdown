import { isolateHistory } from '@codemirror/commands'
import { EditorSelection, findClusterBreak } from '@codemirror/state'
import type { connectAgent } from '../agent/bridge'
import type { Suggest } from '../editor/completion'
import type { editor } from '../editor/editor'
import { formulaAt } from '../editor/math'
import type { preview } from '../editor/preview'
import { labelsOutside } from '../notebook/labels'
import { combiners, type Combine } from '../notebook/merge'
import { noteName, visible, type Note } from '../notebook/notebook'
import type { NewNote, notebookSession } from '../notebook/notebookSession'
import type { Store } from '../notebook/store'
import type { Block } from '../render/render'
import { picker } from '../search/picker'
import { $, dialog, modal, notify } from '../ui/ui'
import { saveSettings, settings } from './config'
import { editorEvents } from './events'
import { defineMacros } from './macros'
import type { Scope } from './pluginHost'
import type { Settings } from './settings'

type NoteText = Readonly<Pick<Note, 'path' | 'text'>>

function noteText({ path, text }: Note): NoteText {
  return { path, text }
}

type Host = {
  cm: Pick<ReturnType<typeof editor>, 'view' | 'position' | 'complete'>
  session: Pick<ReturnType<typeof notebookSession>, 'current' | 'list' | 'canGoBack' | 'addPlace'>
  store: Pick<Store, 'notes' | 'recent' | 'comments'>
  live: Pick<ReturnType<typeof preview>, 'onRender' | 'draw'>
  openNote: (path: string, line?: number, column?: number) => void
  addNote: (path: string, text: string, options?: NewNote) => void
  putNote: (path: string, text: string) => void
  command: (name: string, arg?: string) => void
  transcribe: ReturnType<typeof connectAgent>['transcribe']
}

// Everything a plugin can do. Each plugin gets its own copy, which takes back
// whatever it registered when the plugin is turned off.
export function pluginEditors({
  cm,
  session,
  store,
  live,
  openNote,
  addNote,
  putNote,
  command,
  transcribe,
}: Host) {
  const { view } = cm
  const escapes = new Set<() => boolean>()

  /** Commands can still ask for an edit while a plugin only shows the note. */
  function locked() {
    if (view.state.readOnly) notify('Go back to editing to change this note.')
    return view.state.readOnly
  }

  function create(scope: Scope, refresh: () => void) {
    scope(() => defineMacros(scope, []))
    let closeDialog = () => {}
    scope(() => closeDialog())
    return {
      // Read
      position: cm.position,
      text: () => session.current().text,
      /** The selected text, or an empty string. */
      selection: () =>
        view.state.selection.ranges.map(({ from, to }) => view.state.sliceDoc(from, to)).join('\n'),
      notes: () => session.list().map(noteText),
      /** Remarks on passages of a note. They are kept apart from its text. */
      comments: {
        of: store.comments.of,
        settle: store.comments.settle,
        follow: store.comments.follow,
        add: store.comments.add,
        remove: store.comments.remove,
        watch: (listener: Parameters<Store['comments']['watch']>[0]) =>
          scope(store.comments.watch(listener)),
      },
      /** Every \label in the other notes. */
      otherLabels: () => labelsOutside(session.current().path, session.list()),
      settings: settings as Readonly<Settings>,

      // React
      on: ((type, listener) => {
        const off = editorEvents.on(type, listener)
        scope(off)
        return off
      }) as typeof editorEvents.on,
      /** Receive the rendered note now and after every edit. */
      onRender: (listener: (blocks: readonly Block[]) => void) => scope(live.onRender(listener)),
      /** Draw some lines of a note as they look there. Lines count from 0. */
      draw: live.draw,
      /** Handle Escape before Vim does. Return true if it closed something. */
      onEscape(handler: () => boolean) {
        escapes.add(handler)
        scope(() => escapes.delete(handler))
      },

      /** Suggest text at the cursor while someone types. All plugins share one list. */
      complete: (suggest: Suggest) => scope(cm.complete(suggest)),

      // Act
      open: openNote,
      /** Whether the command `back` has somewhere to go. */
      canGoBack: session.canGoBack,
      /**
       * Create a note and open it, with the cursor at an offset in its text.
       * A note that is there already opens as it is. A draft does not sync
       * before someone writes in it.
       */
      create(name: string, text: string, options?: NewNote) {
        const path = noteName(name)
        if (visible(store.notes.get(path))) openNote(path)
        else addNote(path, text, options)
      },
      /** Write a note that the plugin keeps, without opening it. */
      save: putNote,
      /** Combine the versions of two devices of such a note, where comparing lines is not enough. */
      combine(path: string, how: Combine) {
        combiners.set(path, how)
        scope(() => combiners.delete(path))
      },
      run: command,
      /**
       * Ask for `extensions` again when they should change. Don't register
       * anything else in there then. The page stays where it is.
       */
      refresh() {
        const place = view.scrollSnapshot()
        refresh()
        view.dispatch({ effects: place })
      },
      saveSettings: (patch: Partial<Settings>) => saveSettings(patch),
      /**
       * Define TeX macros such as `\R = \mathbb{R}`. They win over those in
       * config.json. A new list replaces the last one.
       */
      defineMacros: (macros: readonly string[]) => defineMacros(scope, macros),
      focus: () => view.focus(),
      /** Insert text as one undoable edit. The cursor goes to an offset in it, or to its end. */
      replaceSelection(text: string, cursor = text.length) {
        if (locked()) return
        view.dispatch({
          ...view.state.changeByRange(({ from, to }) => ({
            changes: { from, to, insert: text },
            range: EditorSelection.cursor(from + cursor),
          })),
          annotations: isolateHistory.of('full'),
          userEvent: 'input.paste',
          scrollIntoView: true,
        })
        view.focus()
      },
      /** Change a part of the note as one undoable edit. The cursor stays where it is. */
      replace(changes: { from: number; to?: number; insert: string }) {
        if (locked()) return
        const edit = view.state.changes(changes)
        view.dispatch({
          changes: edit,
          selection: view.state.selection.map(edit, 1),
          annotations: isolateHistory.of('full'),
        })
      },
      /**
       * Insert Markdown that needs lines of its own, such as a code block. The
       * cursor goes to an offset in it, or to the line below.
       */
      insertBlock(markdown: string, cursor = markdown.length + 1) {
        if (locked()) return
        const { doc, selection } = view.state
        const { from, to } = selection.main
        // Leave a blank line above. Quotes and lists that touch become one.
        let prefix = ''
        if (doc.lineAt(from).from < from) prefix = '\n\n'
        else if (from && doc.lineAt(from - 1).text.trim()) prefix = '\n'
        const insert = prefix + markdown + '\n'
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + prefix.length + cursor },
          scrollIntoView: true,
          userEvent: 'input',
        })
        view.focus()
      },
      /**
       * Remember where something should go that takes a while. The place holds
       * while people write on, rename the note or open another one.
       */
      place() {
        if (locked()) return
        const { state } = view
        const { to } = state.selection.main
        const { from, text } = state.doc.lineAt(to)
        // Vim's cursor is on a character, not between two.
        const at = cm.position().mode === 'normal' ? from + findClusterBreak(text, to - from) : to
        // Nothing should come apart, neither a formula nor a word.
        const whole = formulaAt(state, at) ?? state.wordAt(at)
        const inside = whole && whole.from < at
        const place = session.addPlace(
          session.current().path,
          state.doc.toString(),
          inside ? whole.to : at,
        )
        scope(place.release)
        return place
      },
      /**
       * Let the model for images write down in a note what photos say, as one
       * edit. Rejects with a reason for the person who waits.
       */
      transcribe,

      // Show
      notify,
      chooseNote(title: string, paths: Iterable<string>, choose: (note: NoteText) => void) {
        if (dialog.open) return
        const selected = session.current().path
        const notes = new Map<string, Note>()
        for (const path of paths) {
          const note = visible(store.notes.get(path))
          if (note) notes.set(path, note)
        }
        picker(
          { title },
          {
            notes,
            selected,
            recent: store.recent,
            run: command,
            open(path) {
              if (session.current().path !== selected)
                return notify('The active note changed. Try again.')
              const note = visible(store.notes.get(path))
              if (note) choose(noteText(note))
              else notify('This note no longer exists')
            },
          },
        )
      },
      /** Show something in a dialog until it closes. Returns a function that does that. */
      dialog(title: string, content: HTMLElement, closed?: () => void) {
        modal(title)
        $('#body').append(content)
        const close = () => {
          if (content.isConnected) dialog.close()
        }
        const stop = new AbortController()
        const { signal } = stop
        function end() {
          // The dialog before this one can be late to tell that it has closed.
          if (content.isConnected) return
          stop.abort()
          closed?.()
        }
        dialog.addEventListener('close', end, { signal })
        closeDialog = close
        return close
      },
      /** Add a short text to the bar at the bottom. */
      status(id: string): Pick<HTMLElement, 'textContent'> {
        const item = document.createElement('span')
        item.id = id
        item.className = 'plugin-status'
        $('#position').before(item)
        scope(() => item.remove())
        return item
      },
      /** Add a row of buttons below the bar at the bottom. */
      bar(id: string, label: string) {
        const element = document.createElement('div')
        element.id = id
        element.className = 'bar'
        element.role = 'toolbar'
        element.setAttribute('aria-label', label)
        element.hidden = true
        $('#app').append(element)
        scope(() => element.remove())
        return element
      },
      /** Add a panel left of the text. It floats above it on narrow screens. */
      panel(id: string, label: string) {
        const element = document.createElement('section')
        element.id = id
        element.className = 'side-panel'
        element.setAttribute('aria-label', label)
        element.hidden = true
        $('#editor').before(element)
        scope(() => {
          element.remove()
          view.requestMeasure()
        })
        return {
          element,
          get open() {
            return !element.hidden
          },
          get floats() {
            return !element.hidden && getComputedStyle(element).position === 'absolute'
          },
          show(on: boolean) {
            element.hidden = !on
            view.requestMeasure()
          },
        }
      },
    }
  }
  return { create, escape: () => [...escapes].some((handler) => handler()) }
}

export type PluginEditor = ReturnType<ReturnType<typeof pluginEditors>['create']>
