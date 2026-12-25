import { connectAgent } from './agent/bridge'
import { openSearchPanel } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import { alsoNotify, $, count, dialog, notify, message } from './ui/ui'
import { account, type Restore } from './sync/account'
import { repositoryUrl } from './sync/github'
import { editor } from './editor/editor'
import { fileActions } from './ui/fileActions'
import { showStatus, backupDetails, remind } from './sync/status'
import { connectDialog, resumeSetup } from './sync/setup'
import { downloadAll } from './sync/device'
import { versions } from './sync/history'
import { review } from './sync/review'
import { files } from './ui/files'
import { availableName, noteName, visible } from './notebook/notebook'
import { preview } from './editor/preview'
import { openStore } from './notebook/store'
import { streamPath } from './notebook/stream'
import { protectStorage } from './notebook/unload'
import { autosave } from './notebook/autosave'
import { Sync } from './sync/sync'
import { commentsFile, settingsFile } from './sync/ownFiles'
import type { Settings } from './core/settings'
import { bindKeyboard } from './core/keyboard'
import { picker, type PickerSelection } from './search/picker'
import { recover } from './notebook/recovery'
import { notebookSession } from './notebook/notebookSession'
import { editorSnapshot } from './core/editorContext'
import { activity } from './editor/activity'
import { showGuide } from './ui/guide'
import { commandOwner, plugins } from './core/commands'
import type { CoreCommand } from './core/coreCommands'
import { textCommands } from './core/textCommands'
import { followSettings, saveSettings, settings, touch } from './core/config'
import { editConfig } from './ui/configDialog'
import { showPlugins } from './ui/pluginList'
import { offerApp } from './ui/installCard'
import { offerUpdates } from './ui/update'
import { appearance, hint, workspace } from './ui/workspace'
import { editorEvents, exposeEditor } from './core/events'
import { pluginEditors } from './core/pluginEditor'
import { pluginHost } from './core/pluginHost'
import { explain, isBug, isCutOff, logProblem, watchProblems } from './core/problems'
import { showReport } from './ui/report'

// "export pdf" and its siblings run `export` with an argument.
type Handler = Exclude<CoreCommand, `${string} ${string}`>

// Connect the core to the page. Features live in plugins and see only the
// PluginEditor, so adding one never changes this file.
export async function start() {
  const store = await openStore()
  const { notes } = store
  const session = notebookSession(store)
  const { current, list, path: activePath } = session
  const activityLog = activity()
  const local = autosave(store, status, failSave)
  let agent: ReturnType<typeof connectAgent> | undefined
  // Every key tries to save again. Say it once, until that works.
  let warned = false
  const sync = new Sync(store, {
    status,
    changed: (...notes) => book.changed(...notes),
    message: notify,
    expired: (reason) => {
      status()
      // An open dialog is about a sign-in that has ended.
      if ($('#backup')) backup()
      notify(reason, { label: 'Sign in again', run: () => backup() })
    },
    connected(repo, { came, sent, told }) {
      if (came) book.leaveExample()
      protectStorage()
      if (told) return
      const both = came && sent
      alsoNotify(
        both
          ? `${count(came, 'note')} from ${repo} arrived here, and ${sent} went there.`
          : came
            ? `${count(came, 'note')} from ${repo} arrived here.`
            : sent
              ? `All your notes are backed up in ${repo}.`
              : `Connected to ${repo}. Your notes are backed up there from now on.`,
      )
    },
    extras: [
      settingsFile(settings, touch(), (next) => {
        saveSettings(next)
        applySettings()
      }),
      commentsFile(store.comments),
    ],
  })
  const restore: Restore = (texts, open) => book.addAll(texts, open, false)
  const backup = () => account(sync, store, restore)
  store.comments.onChange(() => sync.changedExtras())
  store.recordings.watch(() => status())
  await sync.init()
  watchProblems(
    () => ({ names: [...notes.keys(), sync.repo ?? ''], text: current().text }),
    (error) =>
      notify(isBug(error) ? 'Something went wrong, but you can keep writing.' : explain(error), {
        label: 'Copy problem report',
        run: () => command('report'),
      }),
  )
  const cm = editor($('#editor'), current(), {
    path: activePath,
    command,
    mode(mode) {
      const badge = $('#mode')
      badge.textContent = mode.toUpperCase()
      badge.classList.toggle('insert', mode === 'insert')
      badge.title = settings.vim
        ? 'Vim is on. Press i to write and Esc to stop. Click to turn Vim off.'
        : 'Vim is off. Click to turn it on.'
    },
    cursor(head, line, column) {
      $('#position').textContent = 'Ln ' + line + ', Col ' + column
      if (head !== current().cursor) {
        current().cursor = head
        local.schedule(activePath())
      }
    },
    change(text, transactions) {
      for (const tr of transactions) if (tr.docChanged) activityLog.record(activePath(), tr)
      Object.assign(current(), { text, dirty: true, example: false })
      protectStorage()
      local.schedule(activePath(), true)
      sync.edit()
    },
  })
  const { view } = cm
  const live = preview(view, current, list)
  const editors = pluginEditors({
    cm,
    session,
    store,
    live,
    openNote: (...args) => openNote(...args),
    addNote: (...args) => add(...args),
    putNote: (...args) => book.put(...args),
    command,
    transcribe: (job) => agent!.transcribe(job),
    sort: (job) => agent!.sort(job),
    speech: {
      ready: () => agent!.speech.ready(),
      askForKey: (why) => agent!.speech.askForKey(why),
      writeDown: (...args) => agent!.speech.writeDown(...args),
    },
    async remoteSound(path) {
      const found = sync.link && (await sync.sound(path))
      if (!found) return undefined
      const sound = found.sound.slice().buffer
      await store.recordings.keep(path, sound, found.sha)
      return sound
    },
  })
  const host = pluginHost({
    plugins,
    enabled: ({ id }) => settings.plugins[id],
    editor: editors.create,
    extend: cm.extend,
    notify,
  })
  const layout = workspace(view, () =>
    host
      .menu()
      .map(([id, { label, icon, pressed }]) => [icon, label, () => command(id), hint(id), pressed?.()]),
  )
  const tree = files(list, activePath, (path) => openNote(path), layout.focus, {
    menu: (...args) => actions.row.menu(...args),
    rename: (...args) => actions.row.rename(...args),
    remove: (...args) => actions.row.remove(...args),
    newNote: (...args) => actions.row.newNote(...args),
    drop: (...args) => actions.row.drop(...args),
  })
  const book = session.attach({ cm, tree, sync, local, status, failSave })
  const { openNote, save, add, addAll, agentCommit, title } = book
  exposeEditor(cm.position)
  agent = connectAgent({
    store,
    position: cm.position,
    context: () =>
      editorSnapshot(view.state, cm.position(), activityLog.summary(activePath(), view.state.doc)),
    selection: () =>
      view.state.selection.ranges.map(({ from, to }) => view.state.sliceDoc(from, to)).join('\n'),
    clearActivity: activityLog.clear,
    focusEditor: layout.focus,
    openNote,
    references: live.references,
    applySettings: (next) => configure(next, 'agent'),
    commit: agentCommit,
    // The same function as long as it reads the same key.
    repositoryKey: () => (sync.problem ? undefined : sync.repositoryKey),
    idle: () => sync.idle(15000),
    async calm() {
      const typing = () => view.composing && activePath() === streamPath
      for (let i = 0; typing() && i < 30; i++) await new Promise((done) => setTimeout(done, 100))
    },
  })
  dialog.addEventListener('close', () => {
    if (
      !dialog.open &&
      !$('#menu').matches(':popover-open') &&
      !matchMedia('(pointer:coarse)').matches &&
      (document.activeElement === document.body || document.activeElement?.closest('footer'))
    )
      layout.focus()
  })
  const retry = 'Keep this window open and try again, or export a copy.'
  function failSave(e: unknown) {
    logProblem('Saving failed', e)
    if (!warned)
      unsaved(
        isCutOff(e)
          ? 'The browser lost its connection to your notes. Export a copy, then reload the page.'
          : explain(e) + ' ' + retry,
      )
    warned = true
    status()
  }
  function unsaved(advice = retry) {
    notify('Saving failed. ' + advice, {
      label: 'Try again',
      hint: touch() ? undefined : 'Ctrl S',
      run: () => command('write'),
    })
  }
  function status() {
    if (!store.needsRetry) warned = false
    agent?.refreshAccess()
    showStatus(sync, store, current(), local.busy)
  }
  const actions = fileActions({
    current,
    list,
    notes,
    command,
    html: live.html,
    open: openNote,
    addAll,
    move: book.move,
    remove: book.remove,
    undo: book.undoMove,
    newNote: (folder) => showPicker('new', { query: folder, index: 0 }),
    linked: () => !!sync.repo,
    sounds: store.recordings.sounds,
    keepSounds: (sounds) => store.recordings.take(sounds, list()),
  })
  $('#account').onclick = backup
  $('#status').onclick = () => (store.needsRetry ? unsaved() : backupDetails(sync, store, restore))
  $('#mode').onclick = () => command('togglevim')
  $('#finder').onclick = () => command('open')
  $('#commands').onclick = () => command('commands')
  $('#guide-button').onclick = () => command('guide')
  $('#settings').onclick = () => command('config')
  function timeline() {
    void versions(sync, store, activePath(), {
      replace(path, text) {
        if (path !== activePath()) return
        const before = view.state.doc.toString()
        cm.replaceText(text, 'version')
        notify('This is the earlier version now.', {
          label: 'Undo',
          run() {
            if (!visible(notes.get(path))) return
            if (path !== activePath()) openNote(path)
            cm.replaceText(before, 'version')
          },
        })
      },
      copy: (path, text) => add(availableName(path, notes, 'restored'), text),
      connect: backup,
    })
  }
  /** Make the page look and work as the settings say. */
  function applySettings() {
    appearance()
    cm.reconfigure()
    agent?.configure()
    tree.show(settings.sidebar, false)
    layout.update()
  }
  function configure(patch: Partial<Settings>, origin: 'user' | 'agent' = 'user') {
    const saved = saveSettings(patch, origin)
    applySettings()
    if (origin === 'user') layout.focus()
    return saved
  }
  function showPicker(name: 'open' | 'new' | 'grepnotes' | 'commands', restore?: PickerSelection) {
    picker(
      name,
      {
        notes,
        selected: activePath(),
        recent: store.recent,
        run: command,
        open: openNote,
        remove: ({ path }, selection) => actions.row.remove(path, () => showPicker('open', selection)),
      },
      restore,
    )
  }
  // Accept a name with its argument, such as "export pdf" from the palette.
  function command(name: string, arg?: string) {
    const [id, param] = name.split(' ')
    const plugin = commandOwner(id)
    if (plugin) void host.run(plugin, id, arg ?? param)
    else if (Object.hasOwn(handlers, id)) void handlers[id as Handler](arg ?? param)
    else if (textCommands[id]?.run(view) === false && view.state.readOnly)
      notify('Go back to editing to change this note.')
  }
  /** Open the note that says how the agent checks something. */
  async function editCheck(name: 'proof' | 'feedback') {
    const { checkNote, ...checks } = await import('./agent/checks')
    const { path, text } = checkNote(notes, checks[name])
    if (visible(notes.get(path))) return openNote(path)
    add(path, text)
    notify('The agent goes by this note from now on. Delete it to go back to the original.')
  }
  function write() {
    warned = false
    return save()
  }
  const handlers: Record<Handler, (arg?: string) => unknown> = {
    ...layout.actions,
    findtext: cm.findText,
    search: () => openSearchPanel(view),
    write,
    wq: () => {
      void write()
      command('open')
    },
    quit: () => command('open'),
    open: () => showPicker('open'),
    new: (arg) => (arg === 'here' ? actions.row.newNote(activePath()) : showPicker('new')),
    grepnotes: () => showPicker('grepnotes'),
    commands: () => showPicker('commands'),
    repo: () => {
      const url = repositoryUrl(sync.repo)
      if (!url) return backup()
      window.open(url, '_blank', 'noopener,noreferrer')
    },
    trace: () => agent?.trace(),
    instructions: () => agent?.open({ panel: 'instructions' }),
    guide: showGuide,
    usage: () => agent?.open({ panel: 'usage' }),
    model: (arg) => agent?.open({ panel: arg === 'images' ? 'image-model' : 'model' }),
    agent: (draft) => (draft === 'undo' ? agent?.undo() : agent?.open({ draft })),
    checkproof: (arg = '') =>
      arg === 'edit' ? editCheck('proof') : agent?.open({ command: ('/check-proof ' + arg).trim() }),
    feedback(arg = '') {
      if (arg === 'edit') return editCheck('feedback')
      return agent?.comment(('/feedback ' + arg).trim())
    },
    notes: () => tree.show(),
    rename: actions.rename,
    remove: actions.remove,
    undomove: book.undoMove,
    report: () => showReport({ notes: list(), current: current(), sync: $('#status').textContent! }),
    copy: actions.copyMarkdown,
    import: actions.import,
    previous: book.previous,
    back: book.back,
    forward: book.forward,
    config: () => editConfig(configure),
    plugins: () => showPlugins(configure),
    theme: () =>
      configure({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }),
    togglevim: () => {
      configure({ vim: !settings.vim })
      notify(settings.vim ? 'Vim is on. Press i to write.' : 'Vim is off. Just type.')
    },
    togglewrap: () => configure({ wrap: !settings.wrap }),
    numbers: () => {
      const next = { absolute: 'relative', relative: 'off', off: 'absolute' } as const
      configure({ lineNumbers: next[settings.lineNumbers] })
      notify('Line numbers · ' + settings.lineNumbers)
    },
    account: backup,
    sync: () => (sync.api ? save() : backup()),
    conflicts: () => review(sync, store),
    export: actions.export,
    versions: timeline,
    recover: () => recover(store, (path, text) => add(availableName(path, notes, 'restored'), text)),
    edit: (arg) => {
      if (!arg) return command('open')
      try {
        const path = noteName(arg)
        if (notes.get(path)?.deleted)
          return notify('A deleted note with this name still has to sync. Use another name for now.')
        if (notes.has(path)) openNote(path)
        else add(path, '')
      } catch (e) {
        notify(message(e))
      }
    },
  }
  bindKeyboard(cm, command, tree, editors.escape, () => agent?.close())
  editorEvents.on('macros.changed', () => agent?.configure())
  host.update()
  editorEvents.on('settings.changed', ({ fields }) => {
    if (fields.includes('plugins')) host.update()
    sync.changedExtras()
  })
  followSettings(applySettings)
  void offerUpdates(() => {
    if (store.agentBusy) return 'Wait for the agent to finish, then update.'
    if (store.needsRetry) return 'Press Ctrl S to retry the failed save, then update.'
    return undefined
  })
  offerApp({
    written: () =>
      list().some(({ example, text }) => !example && !!text.trim()) ||
      store.recordings.list().length > 0,
    backedUp: () => !!sync.api,
    linked: () => !!sync.repo,
    backUp: backup,
    save: () => downloadAll(sync, store),
    getNotes: () =>
      connectDialog(sync, store, {
        importFile() {
          dialog.close()
          command('import')
        },
      }),
    busy: () => local.busy || store.agentBusy,
  })
  if (!matchMedia('(pointer:coarse)').matches) layout.focus()
  if (!store.restored)
    notify('Your last changes are not back yet. Make some space on this device, then reload the page.')
  else if (store.rescued.length)
    notify(
      `The last words that you typed in ${store.rescued[0]} are in “Recover notes and drafts”, since another window has changed the note.`,
    )
  title()
  status()
  if (current().cursor)
    view.dispatch({ effects: EditorView.scrollIntoView(current().cursor, { y: 'center' }) })
  // The page is ready. Nothing about the backup may keep someone from writing.
  if (!(await resumeSetup(sync, store))) void sync.run()
  status()
  const ask = () => remind(sync, backup)
  setTimeout(ask, 8000)
  setInterval(ask, 600000)
}
