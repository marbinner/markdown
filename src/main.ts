import { isolateHistory } from '@codemirror/commands'
import type { Change, Undo } from './agent/notebook'
import { EditorView } from '@codemirror/view'
import './style.css'
import {
  $,
  icon,
  modal,
  body,
  dialog,
  dropdown,
  notify,
  message,
  submit,
  type Icon,
  type Item,
} from './ui'
import { account, chooseRepository, versions } from './account'
import { returned } from './auth'
import { editor } from './editor'
import { exportNote, dataUrl } from './export'
import { files } from './files'
import { availableName, noteName, type Note } from './notebook'
import { preview } from './preview'
import { openStore } from './store'
import { Sync } from './sync'
import { editConfig, saveSettings, settings } from './config'
import type { Settings } from './settings'
import { shortcutKeys } from './commands'
import { picker } from './picker'
import { appearance, hint, workspace } from './workspace'

const app = $('#app')
appearance()

async function start() {
  const store = await openStore()
  const { notes } = store
  const list = () => [...notes.values()].filter((n) => !n.deleted)
  function blank(): Note {
    const path = availableName('Untitled.md', new Set(notes.keys()))
    const n = { path, cursor: 0, text: '', example: true }
    notes.set(path, n)
    return n
  }
  let selected = (list().find((n) => n.path === localStorage.lastNote) ?? list()[0] ?? blank()).path
  const current = () => notes.get(selected)!
  let saving = false,
    unsaved = false,
    fault = false,
    localTimer = 0,
    statsTimer = 0
  const sync = new Sync(store, { status, changed, message: notify })
  await sync.init()
  let refreshAgentAccess: (() => void) | undefined
  let updateAgentSelection: (() => void) | undefined
  const cm = editor($('#editor'), current(), {
    command,
    mode(mode) {
      $('#mode').textContent = mode.toUpperCase()
      $('#mode').classList.toggle('insert', mode === 'insert')
    },
    cursor(head, line, column) {
      updateAgentSelection?.()
      $('#position').textContent = 'Ln ' + line + ', Col ' + column
      if (head !== current().cursor) {
        current().cursor = head
        schedule()
      }
    },
    change(text) {
      Object.assign(current(), { text, dirty: true, example: false })
      if (!unsaved) status()
      sync.edit()
      schedule()
      render()
    },
  })
  const { view } = cm
  const live = preview(view, notify)
  const layout = workspace(view)
  dialog.addEventListener('close', () => {
    if (
      !dialog.open &&
      !$('#menu').matches(':popover-open') &&
      !matchMedia('(pointer:coarse)').matches &&
      (document.activeElement === document.body || document.activeElement?.closest('footer'))
    )
      layout.focus()
  })
  const tree = files(
    list,
    () => selected,
    (path) => openNote(path),
    layout.focus,
  )
  function schedule() {
    unsaved = true
    if (!localTimer) localTimer = window.setTimeout(flush, 150)
  }
  function failSave(e: unknown) {
    fault = true
    notify('Local save failed. Export a copy. ' + message(e))
    status()
  }
  async function flush() {
    clearTimeout(localTimer)
    localTimer = 0
    if (!unsaved) return
    unsaved = false
    saving = true
    try {
      await store.apply(current())
      fault = false
    } catch (e) {
      failSave(e)
    } finally {
      saving = false
      status()
    }
  }
  function render() {
    live.update(current().text, settings.macros.join('\n'))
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
    refreshAgentAccess?.()
    const el = $('#status')
    let name: Icon = 'HardDrive',
      label = 'Saved locally'
    if (fault) {
      name = 'TriangleAlert'
      label = 'Save failed'
    } else if (list().some((n) => n.conflict)) {
      name = 'TriangleAlert'
      label = 'Conflict'
    } else if (!navigator.onLine) {
      name = 'CloudOff'
      label = 'Offline'
    } else if (sync.busy) {
      name = 'RefreshCw'
      label = 'Syncing'
    } else if (sync.problem) {
      name = 'TriangleAlert'
      label = 'Sync failed'
    } else if (sync.repo && !sync.api) {
      name = 'CloudOff'
      label = 'Sign in to sync'
    } else if ((unsaved || saving) && current().dirty) label = 'Saving…'
    else if (sync.api && sync.dirty) {
      name = 'CloudUpload'
      label = 'Backup pending'
    } else if (sync.api) {
      name = 'CloudCheck'
      label = current().example ? 'Local draft' : 'Synced'
    }
    const span = document.createElement('span')
    span.textContent = label
    el.classList.toggle('warning', name === 'TriangleAlert')
    el.replaceChildren(icon(name), span)
    el.title = sync.problem || label + ' · Backup details'
    $('#account span').textContent = sync.api ? 'Account' : 'Sign in'
    $('#account').title = sync.api ? 'GitHub account' : 'Sign in with GitHub'
    $('#account').setAttribute('aria-label', $('#account').title)
    $('#account').classList.toggle('connected', !!sync.api)
  }
  function title() {
    $('#filename').textContent = selected
    $('#file').title = selected + ' · Note actions'
    document.title = selected
    localStorage.lastNote = selected
    void store.opened(selected).catch(() => notify('Could not save recent files in this browser.'))
    tree.draw()
  }
  function load(path: string) {
    selected = path
    cm.load(current())
    title()
    render()
    status()
  }
  function openNote(path: string, line?: number, column = 0) {
    if (!notes.has(path) || notes.get(path)?.deleted) return notify('Note no longer available')
    if (path !== selected) {
      void flush()
      load(path)
      if (sync.dirty) void sync.run()
    }
    if (settings.sidebar && window.innerWidth <= 1100) tree.show(false)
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
  async function changed(...changes: Note[]) {
    const before = selected
    const old = current()
    const action = store.apply(...changes)
    if (!current() || current().deleted) load(list()[0]?.path ?? blank().path)
    else if (current().text !== old.text) load(before)
    else tree.draw()
    const conflict = changes.find((n) => n.conflict && !n.deleted)
    if (conflict) notify('Both versions preserved. Review ' + conflict.path)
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
    if (fault) throw new Error('Resolve the local save failure before editing.')
    const active = changes.find((n) => n.path === selected)
    const action = store.commit(entry, ...changes)
    if (active?.deleted) {
      clearTimeout(localTimer)
      localTimer = 0
      unsaved = false
      load(list()[0]?.path ?? blank().path)
    } else if (active) {
      const old = view.state.doc.toString(),
        next = active.text.replace(/\r\n?/g, '\n')
      let from = 0,
        suffix = 0
      while (from < old.length && old[from] === next[from]) from++
      while (
        suffix < Math.min(old.length, next.length) - from &&
        old.at(-1 - suffix) === next.at(-1 - suffix)
      )
        suffix++
      view.dispatch({
        changes: { from, to: old.length - suffix, insert: next.slice(from, next.length - suffix) },
        annotations: isolateHistory.of('full'),
      })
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

  let traceWindow: Window | null = null
  function openTrace() {
    if (traceWindow && !traceWindow.closed) {
      traceWindow.focus()
      return
    }
    traceWindow = window.open(new URL('./?trace', location.href), '_blank', 'popup,width=820,height=850')
    if (!traceWindow) notify('Allow pop-ups for this site to open the agent trace.')
    else traceWindow.opener = null
  }
  let chat: ReturnType<typeof import('./agent/chat').createChat> | undefined
  async function openAgent() {
    try {
      chat ??= import('./agent/chat').then(({ createChat }) =>
        createChat({
          store,
          notes,
          commit: agentCommit,
          focusEditor: layout.focus,
          trace: openTrace,
          repositoryKey: () => (sync.problem ? undefined : sync.api?.repositoryKey),
          context() {
            const { doc, selection } = view.state
            const { from, to, head, empty } = selection.main
            return {
              path: selected,
              line: doc.lineAt(head).number,
              lines: empty ? undefined : doc.lineAt(from).number + '–' + doc.lineAt(to).number,
              selection: empty
                ? undefined
                : doc.sliceString(from, Math.min(to, from + 12000)) +
                  (to - from > 12000 ? ' [truncated]' : ''),
            }
          },
        }),
      )
      const panel = await chat
      updateAgentSelection = panel.note
      refreshAgentAccess = panel.refreshAccess
      if (!dialog.open) panel.open()
    } catch (e) {
      chat = undefined
      notify('Could not open agent. ' + message(e))
    }
  }
  $('#agent-status').onclick = () => void openAgent()

  function add(path: string, text: string) {
    const n = { path, text: text.replace(/\r\n?/g, '\n'), cursor: 0, dirty: true }
    void store.apply(n).catch(failSave)
    sync.edit()
    openNote(path)
  }
  function rename() {
    const old = current()
    modal(
      'Rename note',
      '<form><label>File name<input name="name" required autocomplete="off"></label><p>Use a slash to move a note into a folder.</p><button type="submit" class="accent">Rename</button></form>',
    )
    const field = $<HTMLInputElement>('[name=name]')
    field.value = selected
    field.setSelectionRange(0, selected.length - 3)
    submit((data) => {
      const path = noteName(String(data.get('name')))
      if (path === selected) return
      if (notes.has(path)) throw new Error('That file already exists or has a pending deletion.')
      if (current() !== old || sync.busy) throw new Error('Sync in progress or note changed. Try again.')
      void flush()
      const copy = { ...old, path, dirty: true, base: undefined, example: false }
      void store.apply(copy, { ...old, dirty: !!old.base, deleted: true }).catch(failSave)
      sync.edit()
      load(path)
      setTimeout(layout.focus)
    })
  }
  function remove() {
    const path = selected
    modal(
      'Delete note?',
      '<p></p><div class="actions"><button id="cancel-delete" class="outline">Cancel</button><button id="delete" class="danger">Delete note</button></div>',
    )
    $('#cancel-delete').onclick = () => dialog.close()
    $('#cancel-delete').focus()
    $('dialog p').textContent =
      'Remove ' +
      path +
      ' from this device' +
      (sync.repo ? ' and the private repository on the next sync' : '') +
      '?'
    $('#delete').onclick = () => {
      if (sync.busy || path !== selected) {
        $('dialog p').textContent = 'Wait for sync to finish and try again.'
        return
      }
      void flush()
      const n = current()
      void store.apply({ ...n, dirty: !!n.base, deleted: true }).catch(failSave)
      load(list()[0]?.path ?? blank().path)
      sync.edit()
      dialog.close()
    }
  }
  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(current().text)
      notify('Markdown copied')
    } catch {
      notify('Clipboard unavailable. Use the Markdown export instead.')
    }
  }
  $('#mode').onclick = () => command('togglevim')
  $('#new').onclick = () => command('new')
  $('#finder').onclick = () => command('open')
  $('#commands').onclick = () => command('commands')
  $('#settings').onclick = () => command('config')
  $('#import').onclick = () => $('#upload').click()
  const upload = $<HTMLInputElement>('#upload')
  upload.onchange = async () => {
    for (const file of upload.files ?? []) {
      try {
        const path = noteName(file.name.replace(/\.(txt|markdown)$/i, ''))
        add(availableName(path, new Set(notes.keys())), await file.text())
      } catch (e) {
        notify(message(e))
      }
    }
    upload.value = ''
  }
  view.dom.addEventListener(
    'paste',
    async (e) => {
      const image = e.clipboardData?.files[0]
      if (!image || !/^image\/(png|jpeg|gif|webp)$/.test(image.type)) return
      e.preventDefault()
      const path = selected
      const src = await dataUrl(image)
      if (selected === path) view.dispatch(view.state.replaceSelection('![Image](' + src + ')'))
    },
    true,
  )
  async function output(format: string) {
    try {
      await exportNote(format, current(), list(), live.html)
    } catch (e) {
      notify(message(e))
    }
  }
  function exportsMenu() {
    dropdown($('#file'), [
      ['Copy', 'Copy Markdown', copyMarkdown],
      null,
      ['FileCode2', 'Standalone HTML', () => output('html'), '.html'],
      ['FileDown', 'Print / Save as PDF', () => output('pdf'), '.pdf'],
      ['FileText', 'Markdown', () => output('md'), '.md'],
      null,
      ['Archive', 'All notes', () => output('zip'), '.zip'],
    ])
  }
  function timeline() {
    const path = selected
    void versions(sync, path, (text) =>
      add(availableName(path.slice(0, -3) + ' (restored).md', new Set(notes.keys())), text),
    )
  }
  $('#file').onclick = () => {
    const menu: Item[] = [
      ['FilePlus2', 'New note', () => command('new'), hint('new')],
      ['FolderOpen', 'Find or create a note', () => command('open'), hint('open')],
      ['Search', 'Search note contents', () => command('grepnotes'), hint('grepnotes')],
      ['Upload', 'Import Markdown', () => upload.click(), hint('import')],
      ['Download', 'Export', exportsMenu, hint('export')],
      null,
      ['FilePenLine', 'Rename or move', rename, hint('rename')],
      ['History', 'Version history', timeline, hint('versions')],
      null,
      ['Trash2', 'Delete note', remove, hint('remove')],
    ]
    if (install) menu.push(null, ['ArrowDownToLine', 'Install editor', () => install?.prompt()])
    dropdown($('#file'), menu)
  }
  $('#account').onclick = () => account(sync, store)
  $('#status').onclick = () => {
    const conflicts = list().filter((n) => n.conflict)
    if (!conflicts.length) {
      account(sync, store)
      return
    }
    modal(
      'Review conflicting notes',
      '<p>Another device changed or deleted these notes. Open each one to review it. Both versions are kept when available.</p>',
    )
    for (const n of conflicts) {
      const button = document.createElement('button')
      button.className = 'item'
      button.textContent = n.path
      button.onclick = () => {
        dialog.close()
        n.conflict = false
        void store.apply(n).catch(failSave)
        openNote(n.path)
        status()
      }
      body.append(button)
    }
  }
  function configure(patch: Partial<Settings>) {
    saveSettings(patch)
    appearance()
    cm.reconfigure()
    tree.show(settings.sidebar, false)
    layout.update()
    render()
    layout.focus()
  }
  async function save() {
    if (current().example) {
      Object.assign(current(), { example: false, dirty: true })
      unsaved = true
    }
    await flush()
    if (!sync.api && !fault) notify('Saved on this device')
    await sync.run(true, selected)
  }
  function follow(href: string) {
    try {
      const path = decodeURIComponent(new URL(href, 'https://local/' + selected).pathname.slice(1))
      if (notes.has(path) && !notes.get(path)?.deleted) openNote(path)
      else notify('Note not found')
    } catch {
      notify('Invalid file name')
    }
  }
  function command(name: string, arg?: string): void {
    if (layout.command(name)) return
    switch (name) {
      case 'write':
        return void save()
      case 'wq':
        void save()
        return command('open')
      case 'quit':
        return command('open')
      case 'open':
      case 'new':
      case 'grepnotes':
      case 'commands':
        return picker(name, { list, selected, recent: store.recent, run: command, open: openNote })
      case 'trace':
        return openTrace()
      case 'agent':
        return void openAgent()
      case 'notes':
        return tree.show()
      case 'rename':
        return rename()
      case 'remove':
        return remove()
      case 'copy':
        return void copyMarkdown()
      case 'import':
        return upload.click()
      case 'previous': {
        const previous = store.recent.find(
          (p) => p !== selected && notes.has(p) && !notes.get(p)?.deleted,
        )
        if (!previous) return notify('No previous note')
        return openNote(previous)
      }
      case 'config':
        return editConfig(configure)
      case 'theme':
        return configure({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' })
      case 'togglevim':
        return configure({ vim: !settings.vim })
      case 'togglewrap':
        return configure({ wrap: !settings.wrap })
      case 'numbers': {
        const next = { absolute: 'relative', relative: 'off', off: 'absolute' } as const
        configure({ lineNumbers: next[settings.lineNumbers] })
        return notify('Line numbers · ' + settings.lineNumbers)
      }
      case 'account':
        return account(sync, store)
      case 'sync':
        if (sync.api) return void save()
        return account(sync, store)
      case 'export':
        if (arg) void output(arg)
        else exportsMenu()
        break
      case 'versions':
        return timeline()
      case 'edit': {
        if (!arg) return command('open')
        try {
          const path = noteName(arg)
          if (notes.get(path)?.deleted) return notify('This file has a pending deletion')
          if (notes.has(path)) openNote(path)
          else add(path, '')
        } catch (e) {
          notify(message(e))
        }
        break
      }
      case 'follow': {
        const head = view.state.selection.main.head
        const line = view.state.doc.lineAt(head)
        const match = [...line.text.matchAll(/\[[^\]]*\]\(([^)]+\.md)\)/gi)].find(
          (m) => m.index! <= head - line.from && m.index! + m[0].length >= head - line.from,
        )
        if (match) follow(match[1])
        else notify('Place the cursor on a Markdown note link')
      }
    }
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      const action = shortcutKeys.get((e.shiftKey ? 'shift ' : '') + key)
      if (!action) return
      // Switch between pickers without taking shortcuts from forms or the picker navigation keys.
      const switchPicker = key === 'p' || key === 'o'
      if (dialog.open && (!switchPicker || !dialog.querySelector('#picker'))) return
      const menu = $('#menu')
      if (menu.matches(':popover-open')) {
        if (!switchPicker) return
        menu.hidePopover()
      }
      e.preventDefault()
      e.stopPropagation()
      command(action)
    },
    true,
  )
  window.addEventListener('pagehide', () => void flush())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      void flush()
      if (sync.dirty) void sync.run()
    }
  })
  window.addEventListener('beforeunload', (e) => {
    if (unsaved) void flush()
    if (fault) {
      e.preventDefault()
      e.returnValue = true
    }
  })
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

let install: (Event & { prompt: () => Promise<void> }) | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install = e as typeof install
})
window.addEventListener('appinstalled', () => (install = undefined))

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
    { ifAvailable: true },
    async (lock) => {
      if (!lock)
        return blocked(
          'This notebook is already open in this browser. Close the other tab to edit here safely.',
        )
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
