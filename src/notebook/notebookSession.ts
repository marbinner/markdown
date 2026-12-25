import { EditorView } from '@codemirror/view'
import type { Edit } from '../agent/notebook'
import type { autosave } from './autosave'
import type { editor } from '../editor/editor'
import type { files } from '../ui/files'
import { conflicts, originalPath } from './conflicts'
import { prepareLinks } from './links'
import { moved, restored, type Moves } from './moves'
import { availableName, lineFeeds, retired, visible, visibleNotes, type Note } from './notebook'
import { editorEvents } from '../core/events'
import { logProblem } from '../core/problems'
import { navigation } from './navigation'
import { places } from './places'
import type { Store } from './store'
import { streamPath } from './stream'
import { review } from '../sync/review'
import type { Sync } from '../sync/sync'
import { protectStorage } from './unload'
import { $, dialog, notify } from '../ui/ui'
import { focusNote } from '../ui/viewport'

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

export type MoveOptions = {
  /** Whether links in other notes follow. Those in the moved notes always do. */
  relink?: boolean
  /** A new conflict mark. Without this field, notes keep theirs. */
  conflict?: Note['conflict']
}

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
  const { add: addPlace, move: movePlaces } = places()

  function attach({ cm, tree, sync, local, status, failSave }: SessionUI) {
    const { view } = cm
    const locationHere = () => ({ path: selected, offset: view.state.selection.main.head })
    const offerReview = (text: string) =>
      notify(text, { label: 'Review', run: () => review(sync, store) })
    store.watch((paths, moves) => {
      const open = selected
      follow(new Map(moves.filter(([from, to]) => !visible(notes.get(from)) && visible(notes.get(to)))))
      if (selected !== open) title()
      for (const path of paths) {
        const note = visible(notes.get(path))
        if (!note) {
          history.move(path)
          cm.forget(path)
        } else if (note.conflict) offerReview(`Both edits of ${originalPath(note)} are kept.`)
      }
      if (!visible(current())) {
        local.cancel()
        load(latestNote())
      } else if (paths.includes(selected) && view.state.doc.toString() !== lineFeeds(current().text)) {
        showText()
      }
      drawSoon()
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
      // Nobody can act on this, and there may be a message that matters more.
      void store.opened(selected).catch((e) => logProblem('Could not save recent notes', e))
      tree.draw()
    }
    function load(path: string) {
      const before = selected
      selected = path
      try {
        cm.load(current())
      } catch (error) {
        // The editor still shows the note from before, so typing belongs to that one.
        if (visible(notes.get(before))) selected = before
        else {
          selected = availableName('Untitled.md', notes)
          notes.set(selected, { path: selected, cursor: 0, text: '', example: true })
          cm.load(current())
        }
        throw error
      } finally {
        title()
      }
      status()
    }
    // Change the open text in place, so that undo and the cursor stay.
    function showText() {
      try {
        cm.replaceText(current().text, 'external')
      } catch (error) {
        // Never leave an old text there. The next edit would save it.
        logProblem('The open note could not be updated', error)
        cm.load(current())
      }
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
      focusNote(view)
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
        void store.comments.move(new Map([[selected, conflict.path]]))
        selected = conflict.path
        title()
      } else if (!visible(current())) {
        // A settled conflict puts the text back under its old name. Follow it.
        const next = changes.find((n) => n.replaces === selected && !n.deleted)
        if (next) {
          local.cancel()
          history.move(selected, next.path)
          void store.comments.move(new Map([[selected, next.path]]))
          selected = next.path
          cm.replaceText(next.text, 'external')
          title()
        } else load(latestNote())
      } else {
        if (current().text !== old.text) {
          // Map the writing position through incoming edits just as we do for
          // another tab. Reloading the buffer loses selection and undo history.
          showText()
        }
        drawSoon()
      }
      if (conflict) {
        const { length } = conflicts(notes)
        offerReview(
          length > 1
            ? `Sync conflicts in ${length} notes. Both versions are kept.`
            : `Sync conflict in ${originalPath(conflict)}.`,
        )
      }
      try {
        await action
      } catch (e) {
        failSave(e)
        throw e
      }
    }
    // Atomically persist the snapshot with each direct edit. Update the open
    // editor in-place so normal Vim undo, selection and scroll position survive.
    async function agentCommit(edit: Edit, ...changes: Note[]) {
      const entries = [edit].flat()
      if (entries.some(({ kind }) => kind === 'undo') && sync.busy)
        throw new Error('Wait for sync to finish and try /undo again.')
      if (store.needsRetry) throw new Error('The last save failed. Press Ctrl S to try again first.')
      const active = changes.find((n) => n.path === selected)
      const action = store.commit(edit, ...changes)
      if (active?.deleted) {
        local.cancel()
        load(latestNote())
      } else if (active) {
        // Thoughts that went into notes stay there, so an undo in the stream should not bring them back.
        cm.replaceText(active.text, active.path === streamPath ? 'external' : 'agent')
      }
      for (const { path, text, deleted } of changes)
        for (const entry of entries)
          if (path !== selected && !deleted && entry.kind === 'change' && entry.path === path)
            cm.replaceKept(path, entry.before?.text, text)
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
    // On a new device, only the untouched example is open when the notes arrive.
    function leaveExample() {
      const own = list().filter((note) => !note.example)
      if (!own.length) return
      const examples = list().filter((note) => note.example)
      const open = examples.includes(current())
      if (open) local.cancel()
      void store.apply(...examples.map(retired)).catch(failSave)
      if (open) load(latestNote())
      tree.draw()
    }
    /** Write a note without opening it. If it is open, the change appears there. Tells whether it is saved. */
    async function put(path: string, text: string) {
      const action = changed(written(path, text, notes.get(path)?.cursor))
      protectStorage()
      sync.edit()
      status()
      // It reports a failed save by itself.
      return action.then(
        () => true,
        () => false,
      )
    }
    // Tells whether that worked, and reports it if not.
    async function saved(action: Promise<void>) {
      try {
        await action
        return true
      } catch (error) {
        failSave(error)
        local.tryLater()
        return false
      }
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
      const action = store.import(changes)
      protectStorage()
      sync.edit()
      if (visible(current())) showText()
      openNote(open)
      tree.draw()
      status()
      return saved(action)
    }
    // Whatever belongs to a note stays with it under its new path.
    function follow(moves: Moves) {
      for (const [from, to] of moves) {
        history.move(from, to)
        cm.move(from, to)
      }
      movePlaces(moves)
      store.recent.forEach((path, i) => (store.recent[i] = moves.get(path) ?? path))
      tree.follow(moves)
      selected = moves.get(selected) ?? selected
    }
    // Takes back the latest move or deletion.
    let takeBack: (() => Promise<boolean>) | undefined
    // A move retires the old paths and writes the copies in the same local
    // transaction. The originals wait there until the copies can sync. Tells
    // whether everything is saved.
    async function move(moves: Moves, options: MoveOptions = {}) {
      const links = await prepareLinks(list, moves)
      // From here on nothing may wait, since sync and typing change notes, too.
      const before = [...moves.keys()].flatMap((path) => visible(notes.get(path)) ?? [])
      if (before.length < moves.size || [...moves.values()].some((path) => visible(notes.get(path))))
        throw new Error('These notes just changed. Try again.')
      const texts = links()
      const changes: Note[] = []
      for (const note of before) {
        const path = moves.get(note.path)!
        const copy = moved(note, path, notes.get(path))
        copy.text = texts.get(note.path) ?? note.text
        if ('conflict' in options) copy.conflict = options.conflict
        texts.delete(note.path)
        changes.push(copy)
      }
      changes.push(...before.map(retired))
      if (options.relink === false) texts.clear()
      for (const [path, text] of texts)
        changes.push({ ...notes.get(path)!, text, dirty: true, example: false })
      const affected = moves.has(selected) || texts.has(selected)
      if (affected) local.cancel()
      const action = store.move(changes, moves, [...texts.keys()])
      sync.edit()
      follow(moves)
      if (affected) {
        showText()
        title()
      } else tree.draw()
      status()
      editorEvents.publish({ type: 'notes.moved', moves: [...moves] })
      const back = new Map([...moves].map(([from, to]) => [to, from]))
      const [{ conflict }] = before
      takeBack = () => move(back, { ...options, ...('conflict' in options && { conflict }) })
      return saved(action)
    }
    // Expects the notes as they were shown, in case sync changed one meanwhile.
    async function remove(shown: Note[]) {
      const before = shown.flatMap(({ path, text }) => {
        const note = visible(notes.get(path))
        return note?.text === text ? note : []
      })
      if (before.length < shown.length)
        throw new Error(
          shown.length === 1
            ? 'This note just changed. Try again.'
            : 'These notes just changed. Try again.',
        )
      // Another note may be open. Leave its pending autosave alone in that case.
      const open = before.find((note) => note === current())
      if (open) local.cancel()
      const action = store.apply(...before.map(retired))
      sync.edit()
      for (const { path } of before) {
        history.move(path)
        cm.forget(path)
      }
      if (open) load(latestNote())
      else {
        tree.draw()
        status()
      }
      takeBack = () => putBack(before, open)
      return saved(action)
    }
    function putBack(before: Note[], open?: Note) {
      const action = store.apply(
        ...before.map((note) => {
          const { path } = note
          const now = notes.get(path)
          return visible(now)
            ? { ...restored(note), path: availableName(path, notes, 'restored') }
            : restored(note, now)
        }),
      )
      sync.edit()
      if (open) openNote(open.path)
      tree.draw()
      status()
      return saved(action)
    }
    async function undoMove() {
      if (!takeBack)
        return notify('Nothing to undo. Search the commands for “recover” to find deleted notes.')
      const run = takeBack
      takeBack = undefined
      try {
        if (await run()) notify('Everything is back in its place')
      } catch {
        notify('Some of these notes changed since. Nothing was moved back.')
      }
      takeBack = undefined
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
        sync.leave()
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
      leaveExample,
      addAll,
      put,
      move,
      remove,
      undoMove,
      save,
      previous,
      back: () => travel(-1),
      forward: () => travel(1),
    }
  }
  return { list, current, path: () => selected, canGoBack: history.canGoBack, addPlace, attach }
}
