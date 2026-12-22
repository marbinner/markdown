import type { editor } from '../editor/editor'
import { editorEvents } from './events'
import type { notebookSession } from '../notebook/notebookSession'
import { visible, type Note } from '../notebook/notebook'
import { picker } from '../search/picker'
import type { Store } from '../notebook/store'
import { $, dialog, notify } from '../ui/ui'

type NoteText = Readonly<Pick<Note, 'path' | 'text'>>

function noteText({ path, text }: Note): NoteText {
  return { path, text }
}

type Host = {
  cm: Pick<ReturnType<typeof editor>, 'view' | 'position'>
  session: Pick<ReturnType<typeof notebookSession>, 'current' | 'list'>
  store: Pick<Store, 'notes' | 'recent'>
  openNote: (path: string, line?: number, column?: number) => void
  command: (name: string, arg?: string) => void
}

// Features read the latest document on demand. All edits pass through the
// editor transaction so selection, undo, autosave and sync stay together.
export function createFeatureEditor({ cm, session, store, openNote, command }: Host) {
  const { view } = cm
  return {
    on: editorEvents.on,
    position: cm.position,
    text: () => session.current().text,
    notes: () => session.list().map(noteText),
    open: openNote,
    notify,
    replaceSelection(text: string) {
      view.dispatch({
        ...view.state.replaceSelection(text),
        userEvent: 'input.paste',
        scrollIntoView: true,
      })
      view.focus()
    },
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
            if (session.current().path !== selected) return notify('The active note changed. Try again.')
            const note = visible(store.notes.get(path))
            if (note) choose(noteText(note))
            else notify('Note no longer available')
          },
        },
      )
    },
    status(id: string): Pick<HTMLElement, 'textContent' | 'remove'> {
      const item = document.createElement('span')
      item.id = id
      item.className = 'feature-status'
      $('#position').before(item)
      return item
    },
  }
}

export type FeatureEditor = ReturnType<typeof createFeatureEditor>
