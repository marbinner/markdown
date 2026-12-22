import { EditorView } from '@codemirror/view'
import type { Change, Undo } from '../agent/notebook'
import type { autosave } from './autosave'
import type { editor } from '../editor/editor'
import type { files } from '../ui/files'
import { moveLinks } from './links'
import { availableName, lineFeeds, retired, visible, visibleNotes, type Note } from './notebook'
import { editorEvents } from '../core/events'
import { navigation } from './navigation'
import type { Store } from './store'
import type { Sync } from '../sync/sync'
import { protectStorage } from './unload'
import { $, dialog, notify } from '../ui/ui'

type SessionUI = {
  cm: ReturnType<typeof editor>
  tree: ReturnType<typeof files>
  sync: Sync
  local: ReturnType<typeof autosave>
  status: () => void
  failSave: (error: unknown) => void
}

/** Where the cursor starts, and whether the note can still give way to another. */
export type NewNote = { cursor?: number; draft?: boolean }

// Each window has one writing position, editor and navigation history.
// All sources of notebook mutations use the same selection and save rules.
export function notebookSession(store: Store) {
  const { notes } = store
  const list = () => visibleNotes(notes)
  // Go back to the last note that is still there, for example after a deletion.
  function latestNote() {
    const path = store.recent.find((path) => visible(notes.get(path))) ?? list()[0]?.path
    if (path) return path
    const untitled = availableName('Untitled.md', notes)
    notes.set(untitled, { path: untitled, cursor: 0, text: '', example: true })
    return untitled
  }
  let selected = latestNote()
  const current = () => notes.get(selected)!
  const history = navigation()

  function attach({ cm, tree, sync, local, status, failSave }: SessionUI) {
    const { view } = cm
    const locationHere = () => ({ path: selected, offset: view.state.selection.main.head })
    store.watch((paths) => {
      for (const path of paths) {
        if (!visible(notes.get(path))) {
          history.move(path)
          cm.forget(path)
        } else if (notes.get(path)?.conflict) notify('Both edits kept. Review ' + path)
      }
      if (!visible(current())) {
        local.cancel()
        load(latestNote())
      } else if (paths.includes(selected) && view.state.doc.toString() !== lineFeeds(current().text)) {
        cm.replaceText(current().text, 'external')
      }
      tree.draw()
      if (dialog.open) dialog.querySelector('#picker input')?.dispatchEvent(new Event('input'))
      status()
    })
    function title() {
      // A phone leaves the folder out, so that the name fits.
      const folder = document.createElement('span')
      folder.textContent = selected.slice(0, selected.lastIndexOf('/') + 1)
      $('#filename').replaceChildren(folder, selected.slice(folder.textContent.length))
      $('#file').title = selected + ' · Note actions'
      document.title = selected
      editorEvents.publish({ type: 'note.opened', ...cm.position() })
      void store.opened(selected).catch(() => notify('Could not save recent files in this browser.'))
      tree.draw()
    }
    function load(path: string) {
      selected = path
      cm.load(current())
      title()
      status()
    }
    function travel(direction: -1 | 1) {
      const target = history.jump(direction, locationHere(), (p) => !!visible(notes.get(p)))
      if (!target) return
      openNote(target.path, undefined, 0, true)
      const anchor = Math.min(target.offset, view.state.doc.length)
      if (view.state.selection.main.head !== anchor)
        view.dispatch({ selection: { anchor }, scrollIntoView: true })
    }
    function openNote(path: string, line?: number, column = 0, restoring = false) {
      if (!visible(notes.get(path))) return notify('This note no longer exists')
      if (!restoring && (path !== selected || line)) history.leave(locationHere())
      if (path !== selected) {
        cm.remember(selected)
        void local.flush()
        load(path)
        if (sync.dirty) void sync.run()
      }
      if (tree.overlaysEditor()) tree.show(false)
      if (line) {
        const target = view.state.doc.line(Math.min(line, view.state.doc.lines))
        const anchor = Math.min(target.from + column, target.to)
        view.dispatch({
          selection: { anchor },
          effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
        })
      }
      view.focus()
    }
    // Notes arrive one by one from a new device's first sync. Draw the list a
    // few times a second at most.
    let drawing: number | undefined
    function drawSoon() {
      drawing ??= window.setTimeout(() => {
        drawing = undefined
        tree.draw()
      }, 200)
    }
    async function changed(...changes: Note[]) {
      const old = current()
      const conflict = changes.find((n) => n.conflict && !n.deleted && !notes.get(n.path)?.conflict)
      const replaced = changes.some((n) => n.path === selected)
      const action = store.apply(...changes)
      if (replaced && conflict?.dirty && conflict.path !== selected && old.dirty) {
        // Reconciliation moved our draft to a new path. Keep the editor,
        // selection and undo stack attached to it, even after a remote deletion.
        local.cancel()
        selected = conflict.path
        title()
      } else if (!visible(current())) {
        // A settled conflict puts the text back under its old name. Follow it.
        const next = changes.find((n) => n.replaces === selected && !n.deleted)
        if (next) {
          local.cancel()
          history.move(selected, next.path)
          selected = next.path
          cm.replaceText(next.text, 'external')
          title()
        } else load(latestNote())
      } else {
        if (current().text !== old.text) {
          // Map the writing position through incoming edits just as we do for
          // another tab. Reloading the buffer loses selection and undo history.
          cm.replaceText(current().text, 'external')
        }
        drawSoon()
      }
      if (conflict) notify('Sync conflict. Review ' + conflict.path)
      try {
        await action
      } catch (e) {
        failSave(e)
        throw e
      }
    }
    // Atomically persist the snapshot with each direct edit. Update the open
    // editor in-place so normal Vim undo, selection and scroll position survive.
    async function agentCommit(entry: Change | Undo, ...changes: Note[]) {
      if (entry.kind === 'undo' && sync.busy)
        throw new Error('Wait for sync to finish and try /undo again.')
      if (store.needsRetry) throw new Error('The last save failed. Press Ctrl S to try again first.')
      const active = changes.find((n) => n.path === selected)
      const action = store.commit(entry, ...changes)
      if (active?.deleted) {
        local.cancel()
        load(latestNote())
      } else if (active) {
        cm.replaceText(active.text)
      }
      tree.draw()
      sync.edit()
      status()
      try {
        await action
      } catch (e) {
        failSave(e)
        throw e
      }
    }

    // GitHub may not know yet that an earlier note with this name was deleted.
    // Build on that one, so that the new text replaces it there.
    function written(path: string, text: string, cursor = 0): Note {
      const old = notes.get(path)
      const conflict = visible(old)?.conflict
      return { ...old, path, text, cursor, dirty: true, deleted: false, example: false, conflict }
    }
    // A draft stays on this device until someone writes in it. If GitHub brings
    // a note with the same name first, that one takes its place.
    function add(path: string, text: string, { cursor, draft = false }: NewNote = {}) {
      const note = written(path, lineFeeds(text), cursor)
      if (draft && !notes.has(path)) Object.assign(note, { example: true, dirty: false })
      void store.apply(note).catch(failSave)
      if (note.dirty) sync.edit()
      openNote(path)
    }
    // Save an import in one step and open one of its notes. The untouched starter
    // note makes way for a whole notebook. Tells whether everything is saved.
    async function addAll(texts: Pick<Note, 'path' | 'text'>[], open: string, restoring: boolean) {
      // Keep what was typed a moment ago for the recovery list, too. Do not wait,
      // since sync could bring a note with one of these names in the meantime.
      void local.flush()
      const changes = texts.map(({ path, text }) => written(path, text))
      const paths = new Set(texts.map(({ path }) => path))
      if (restoring && list().every((note) => note.example))
        changes.push(...list().flatMap((note) => (paths.has(note.path) ? [] : retired(note))))
      const saved = store.import(changes)
      protectStorage()
      sync.edit()
      if (visible(current())) cm.replaceText(current().text, 'external')
      openNote(open)
      tree.draw()
      status()
      try {
        await saved
        return true
      } catch (error) {
        failSave(error)
        return false
      }
    }
    // A rename and a deletion both retire the old path. Write the new copy
    // in the same local transaction and keep the original until it can sync.
    async function moveOrDelete(shown: Note, destination?: string, updateLinks = false) {
      if (destination === shown.path) return
      // Sync may have updated the entry while the dialog was open.
      const note = visible(notes.get(shown.path))
      const active = current() === note
      if (!note || note.text !== shown.text || (destination && !active))
        throw new Error('This note just changed. Try again.')
      if (destination && notes.has(destination))
        throw new Error('A note with this name exists, or was just deleted. Use another name.')
      // A picker deletion can target a different note. Leave the active
      // buffer and its pending autosave alone in that case.
      if (active) local.cancel()
      const changes: Note[] = [retired(note)]
      const relinked: string[] = []
      if (destination) {
        const texts = updateLinks ? moveLinks(list(), note.path, destination) : new Map<string, string>()
        const text = texts.get(note.path) ?? note.text
        // Change the open buffer in place, so that undo still works afterwards.
        cm.replaceText(text, 'external')
        const copy: Note = { ...note, text, path: destination, dirty: true, example: false }
        copy.base = copy.sent = undefined
        // A new name of its own settles a conflict.
        copy.conflict = undefined
        if (note.base || note.sent) copy.replaces = note.path
        changes.unshift(copy)
        for (const [path, text] of texts)
          if (path !== note.path) {
            changes.push({ ...notes.get(path)!, text, dirty: true, example: false })
            relinked.push(path)
          }
      }
      const saved = store.rename(changes, relinked).catch(failSave)
      sync.edit()
      history.move(note.path, destination)
      if (destination) cm.remember(destination)
      else cm.forget(note.path)
      if (active) load(destination ?? latestNote())
      else {
        tree.draw()
        status()
      }
      // Keep the confirmation open until the local transaction settles.
      await saved
    }
    async function save() {
      const path = selected
      if (current().example) {
        Object.assign(current(), { example: false, dirty: true })
      }
      local.schedule(path)
      await local.flush(true)
      if (!sync.api && !store.needsRetry) notify('Saved on this device')
      await sync.run(true, path)
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        void local.flush()
        if (sync.dirty) void sync.run()
      }
    })

    function previous() {
      const path = store.recent.find((p) => p !== selected && visible(notes.get(p)))
      if (!path) return notify('No previous note')
      openNote(path)
    }
    return {
      openNote,
      title,
      changed,
      agentCommit,
      add,
      addAll,
      moveOrDelete,
      save,
      previous,
      back: () => travel(-1),
      forward: () => travel(1),
    }
  }
  return { list, current, path: () => selected, attach }
}
