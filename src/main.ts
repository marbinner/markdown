import { connectAgent } from './agent/bridge'
import { openSearchPanel } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import './style.css'
import { $, modal, dialog, notify, message } from './ui'
import { account, chooseRepository, versions } from './account'
import { returned } from './auth'
import { repositoryUrl } from './github'
import { editor } from './editor'
import { fileActions } from './fileActions'
import { showStatus, backupDetails } from './status'
import { files } from './files'
import { documentOutline } from './outline'
import { availableName, noteName, visible } from './notebook'
import { preview } from './preview'
import { openStore } from './store'
import { autosave } from './autosave'
import { Sync } from './sync'
import { editConfig, saveSettings, settings } from './config'
import type { Settings } from './settings'
import { commands } from './commands'
import { bindKeyboard } from './keyboard'
import { picker, type PickerSelection } from './picker'
import { appearance, workspace } from './workspace'
import { recover } from './recovery'
import { backlinks, linkAt } from './links'
import { notebookSession } from './notebookSession'
import { editorEvents, exposeEditor } from './events'
import { editorSnapshot } from './editorContext'
import { activity } from './activity'
import { showGuide } from './guide'

const app = $('#app')
appearance()

async function start() {
  const store = await openStore()
  const { notes } = store
  const session = notebookSession(store)
  const { current, list, path: activePath } = session
  const activityLog = activity()
  let statsTimer = 0
  const local = autosave(store, status, failSave)
  let agent: ReturnType<typeof connectAgent> | undefined
  const sync = new Sync(store, {
    status,
    changed: (...notes) => book.changed(...notes),
    message: notify,
  })
  await sync.init()
  const outline = documentOutline(
    (line) => openNote(activePath(), line),
    () => command('outline'),
  )
  const cm = editor($('#editor'), current(), {
    path: activePath,
    list,
    command,
    mode(mode) {
      $('#mode').textContent = mode.toUpperCase()
      $('#mode').classList.toggle('insert', mode === 'insert')
    },
    cursor(head, line, column) {
      outline.cursor(line)
      $('#position').textContent = 'Ln ' + line + ', Col ' + column
      if (head !== current().cursor) {
        current().cursor = head
        local.schedule(activePath())
      }
    },
    change(text, transactions) {
      for (const tr of transactions) if (tr.docChanged) activityLog.record(activePath(), tr)
      Object.assign(current(), { text, dirty: true, example: false })
      const starting = !local.busy
      local.schedule(activePath())
      if (starting) status()
      sync.edit()
      render()
    },
  })
  const { view } = cm
  const live = preview(view, notify, outline.update)
  const layout = workspace(view, outline)
  const tree = files(list, activePath, (path) => openNote(path), layout.focus)
  const book = session.attach({ cm, tree, outline, sync, local, render, status, failSave })
  const { openNote, save, add, moveOrDelete, agentCommit, title } = book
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
  function refreshPreview() {
    live.update({
      text: current().text,
      macros: settings.macros.join('\n'),
      numbered: settings.numbered,
    })
  }
  editorEvents.subscribe((event) => {
    if (
      event.type === 'settings.changed' &&
      (event.fields.includes('macros') || event.fields.includes('numbered'))
    )
      refreshPreview()
  })
  function render() {
    refreshPreview()
    clearTimeout(statsTimer)
    statsTimer = window.setTimeout(() => {
      const words =
        current()
          .text.replace(/!\[[^\]]*\]\([^)]+\)/g, '')
          .match(/[\p{L}\d]+/gu)?.length || 0
      $('#words').textContent = words + ' word' + (words === 1 ? '' : 's')
    }, 180)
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
  async function incoming() {
    const target = activePath()
    const matches = await backlinks(target, list())
    if (target !== activePath() || dialog.open) return
    if (!matches.size) return notify('No other notes link here yet.')
    picker('backlinks', {
      notes: new Map([...matches].map(([path, m]) => [path, m.note])),
      selected: activePath(),
      recent: store.recent,
      run: command,
      open(path) {
        const { line, column } = matches.get(path)!
        openNote(path, line, column)
      },
    })
  }
  function template() {
    const templates = list().filter((n) => n.path.startsWith('Templates/'))
    if (!templates.length) return notify('Save a note in Templates/ to use it as a template.')
    picker('template', {
      notes: new Map(templates.map((n) => [n.path, n])),
      selected: activePath(),
      recent: store.recent,
      run: command,
      open(path) {
        const note = visible(notes.get(path))
        if (!note) return notify('Template no longer available')
        view.dispatch({
          ...view.state.replaceSelection(note.text),
          userEvent: 'input.paste',
          scrollIntoView: true,
        })
        view.focus()
      },
    })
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
  const runCommand = commands({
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
    backlinks: incoming,
    template,
    follow: () => {
      const path = linkAt(current(), view.state.selection.main.head)
      if (path) openNote(path)
      else notify('Place the cursor on a Markdown note link')
    },
  })
  bindKeyboard(view, command, tree, outline, () => agent?.close())
  if (!matchMedia('(pointer:coarse)').matches) layout.focus()
  title()
  render()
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
