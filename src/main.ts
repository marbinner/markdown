import { connectAgent } from './agent/bridge'
import { openSearchPanel } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import './ui/style.css'
import { $, modal, dialog, notify, message } from './ui/ui'
import { account, chooseRepository, versions } from './sync/account'
import { returned } from './sync/auth'
import { repositoryUrl } from './sync/github'
import { editor } from './editor/editor'
import { fileActions } from './ui/fileActions'
import { showStatus, backupDetails } from './sync/status'
import { files } from './ui/files'
import { createFeatureEditor } from './core/featureEditor'
import { wordCount } from './plugins/word-count'
import { documentOutline } from './plugins/outline'
import { mathEditing } from './plugins/math'
import { noteLinks } from './plugins/links/completion'
import { availableName, noteName } from './notebook/notebook'
import { preview } from './editor/preview'
import { openStore } from './notebook/store'
import { protectStorage } from './notebook/unload'
import { autosave } from './notebook/autosave'
import { Sync } from './sync/sync'
import { editConfig, saveSettings, settings } from './core/config'
import type { Settings } from './core/settings'
import { commands } from './core/commands'
import { bindKeyboard } from './core/keyboard'
import { picker, type PickerSelection } from './search/picker'
import { appearance, workspace } from './ui/workspace'
import { recover } from './notebook/recovery'
import { notebookSession } from './notebook/notebookSession'
import { exposeEditor } from './core/events'
import { editorSnapshot } from './core/editorContext'
import { activity } from './editor/activity'
import { showGuide } from './ui/guide'

const app = $('#app')
appearance()

async function start() {
  const store = await openStore()
  const { notes } = store
  const session = notebookSession(store)
  const { current, list, path: activePath } = session
  const activityLog = activity()
  const local = autosave(store, status, failSave)
  let agent: ReturnType<typeof connectAgent> | undefined
  const sync = new Sync(store, {
    status,
    changed: (...notes) => book.changed(...notes),
    message: notify,
  })
  await sync.init()
  const cm = editor($('#editor'), current(), {
    path: activePath,
    extensions: [noteLinks(activePath, list), mathEditing],
    command,
    mode(mode) {
      $('#mode').textContent = mode.toUpperCase()
      $('#mode').classList.toggle('insert', mode === 'insert')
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
      const starting = !local.busy
      local.schedule(activePath())
      if (starting) status()
      sync.edit()
    },
  })
  const { view } = cm
  const api = createFeatureEditor({
    cm,
    session,
    store,
    openNote: (...args) => openNote(...args),
    command,
  })
  const outline = documentOutline(api, () => command('outline'))
  const layout = workspace(view, outline)
  const tree = files(list, activePath, (path) => openNote(path), layout.focus)
  const book = session.attach({ cm, tree, sync, local, status, failSave })
  const { openNote, save, add, moveOrDelete, agentCommit, title } = book
  const live = preview(view, api, outline.update)
  wordCount(api)
  exposeEditor(cm.position)
  agent = connectAgent({
    store,
    position: cm.position,
    context: () =>
      editorSnapshot(view.state, cm.position(), activityLog.summary(activePath(), view.state.doc)),
    clearActivity: activityLog.clear,
    focusEditor: layout.focus,
    applySettings: (next) => configure(next, 'agent'),
    commit: agentCommit,
    repositoryKey: () => (sync.problem ? undefined : sync.api?.repositoryKey),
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
  function failSave(e: unknown) {
    notify('Local save failed. Retry with Ctrl S or export a copy. ' + message(e))
    status()
  }
  function status() {
    agent?.refreshAccess()
    showStatus(sync, store, current(), local.busy)
  }
  const actions = fileActions(view, {
    current,
    list,
    command,
    html: live.html,
    add: (path, text) => add(availableName(path, notes), text),
    moveOrDelete,
    linked: () => !!sync.repo,
  })
  $('#account').onclick = () => account(sync, store)
  $('#status').onclick = () => backupDetails(sync, store, openNote, status, failSave)
  $('#mode').onclick = () => command('togglevim')
  $('#finder').onclick = () => command('open')
  $('#commands').onclick = () => command('commands')
  $('#guide-button').onclick = () => command('guide')
  $('#settings').onclick = () => command('config')
  function timeline() {
    const path = activePath()
    void versions(sync, path, (text) => add(availableName(path, notes, 'restored'), text))
  }
  function configure(patch: Partial<Settings>, origin: 'user' | 'agent' = 'user') {
    const saved = saveSettings(patch, origin)
    appearance()
    cm.reconfigure()
    agent?.configure()
    tree.show(settings.sidebar, false)
    layout.update()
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
        remove: (note, selection) => actions.remove(note, () => showPicker('open', selection)),
      },
      restore,
    )
  }
  function command(name: string, arg?: string) {
    runCommand(name, arg)
  }
  const runCommand = commands(api, {
    ...layout.actions,
    findtext: cm.findText,
    search: () => openSearchPanel(view),
    write: save,
    wq: () => {
      void save()
      command('open')
    },
    quit: () => command('open'),
    open: () => showPicker('open'),
    new: () => showPicker('new'),
    grepnotes: () => showPicker('grepnotes'),
    commands: () => showPicker('commands'),
    repo: () => {
      const url = repositoryUrl(sync.repo)
      if (!url) return account(sync, store)
      window.open(url, '_blank', 'noopener,noreferrer')
    },
    trace: () => agent?.trace(),
    instructions: () => agent?.open('instructions'),
    guide: showGuide,
    usage: () => agent?.open('usage'),
    agent: () => agent?.open(),
    notes: () => tree.show(),
    rename: actions.rename,
    remove: () => actions.remove(),
    copy: actions.copyMarkdown,
    import: actions.upload,
    previous: book.previous,
    back: book.back,
    forward: book.forward,
    diagram: actions.diagram,
    config: () => editConfig(configure),
    theme: () =>
      configure({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }),
    togglevim: () => configure({ vim: !settings.vim }),
    togglewrap: () => configure({ wrap: !settings.wrap }),
    numbers: () => {
      const next = { absolute: 'relative', relative: 'off', off: 'absolute' } as const
      configure({ lineNumbers: next[settings.lineNumbers] })
      notify('Line numbers · ' + settings.lineNumbers)
    },
    account: () => account(sync, store),
    sync: () => (sync.api ? save() : account(sync, store)),
    export: actions.export,
    versions: timeline,
    recover: () => recover(store, (path, text) => add(availableName(path, notes, 'restored'), text)),
    edit: (arg) => {
      if (!arg) return command('open')
      try {
        const path = noteName(arg)
        if (notes.get(path)?.deleted) return notify('This file has a pending deletion')
        if (notes.has(path)) openNote(path)
        else add(path, '')
      } catch (e) {
        notify(message(e))
      }
    },
  })
  bindKeyboard(view, command, tree, outline, () => agent?.close())
  if (!matchMedia('(pointer:coarse)').matches) layout.focus()
  title()
  status()
  if (current().cursor)
    view.dispatch({ effects: EditorView.scrollIntoView(current().cursor, { y: 'center' }) })
  try {
    const access = await returned()
    if (access) await chooseRepository(sync, access)
    else void sync.run()
  } catch (e) {
    notify(message(e))
  }
  status()
}

function blocked(reason: string) {
  app.inert = true
  modal('Cannot open this notebook', '<p></p><button class="accent" id="retry">Try again</button>')
  $('dialog p').textContent = reason
  $('.dialog-head button').hidden = true
  dialog.oncancel = (e) => e.preventDefault()
  dialog.onclick = null
  $('#retry').onclick = () => location.reload()
}
async function boot() {
  if (location.search === '?trace') {
    app.hidden = true
    const { showTrace } = await import('./agent/trace')
    return showTrace()
  }
  if (!navigator.locks) return start()
  await navigator.locks.request(
    'folio:' + import.meta.env.BASE_URL,
    { mode: 'shared', ifAvailable: true },
    async (lock) => {
      if (!lock) return blocked('An older editor is open. Reload it before opening another window.')
      await start()
      await new Promise<void>((resolve) =>
        window.addEventListener('pagehide', () => resolve(), { once: true }),
      )
    },
  )
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
boot().catch((e) => {
  console.error(e)
  blocked(message(e))
})
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js')
      .catch(() => notify('Offline installation failed. Reconnect and reload.'))
  })
}
