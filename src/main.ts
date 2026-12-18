import { connectAgent } from './agent/bridge'
import type { Change, Undo } from './agent/notebook'
import { EditorView } from '@codemirror/view'
import './style.css'
import { $, modal, dialog, notify, message, submit } from './ui'
import { account, chooseRepository, versions } from './account'
import { returned } from './auth'
import { repositoryUrl } from './github'
import { editor } from './editor'
import { fileActions } from './fileActions'
import { showStatus, backupDetails } from './status'
import { files } from './files'
import { documentOutline } from './outline'
import { availableName, noteName, type Note } from './notebook'
import { preview } from './preview'
import { openStore } from './store'
import { autosave } from './autosave'
import { Sync } from './sync'
import { editConfig, saveSettings, settings } from './config'
import type { Settings } from './settings'
import { shortcutKeys } from './commands'
import { picker } from './picker'
import { appearance, workspace } from './workspace'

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
  const last = store.recent[0] ?? localStorage.lastNote
  let selected = (list().find((n) => n.path === last) ?? list()[0] ?? blank()).path
  const current = () => notes.get(selected)!
  let statsTimer = 0
  const local = autosave(store, status, failSave)
  let agent: ReturnType<typeof connectAgent> | undefined
  const sync = new Sync(store, { status, changed, message: notify })
  await sync.init()
  const outline = documentOutline(
    (line) => openNote(selected, line),
    () => command('outline'),
  )
  const cm = editor($('#editor'), current(), {
    command,
    mode(mode) {
      $('#mode').textContent = mode.toUpperCase()
      $('#mode').classList.toggle('insert', mode === 'insert')
    },
    cursor(head, line, column) {
      outline.cursor(line)
      agent?.note()
      $('#position').textContent = 'Ln ' + line + ', Col ' + column
      if (head !== current().cursor) {
        current().cursor = head
        local.schedule(selected)
      }
    },
    change(text) {
      Object.assign(current(), { text, dirty: true, example: false })
      const starting = !local.busy
      local.schedule(selected)
      if (starting) status()
      sync.edit()
      render()
    },
  })
  const { view } = cm
  const live = preview(view, notify, outline.update)
  view.dom.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !event.isComposing && view.hasFocus) {
        if (tree.overlaysEditor()) tree.show(false)
        else if (outline.floats()) command('outline')
        else return // Let Vim handle its own modes, prefixes and selections.
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (
        !settings.outline ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing
      )
        return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      event.stopPropagation()
      outline.move(event.key === 'ArrowUp' ? -1 : 1)
    },
    true,
  )
  const layout = workspace(view, outline)
  agent = connectAgent(view, {
    store,
    path: () => selected,
    focusEditor: layout.focus,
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
  const tree = files(
    list,
    () => selected,
    (path) => openNote(path),
    layout.focus,
  )
  function failSave(e: unknown) {
    notify('Local save failed. Retry with Ctrl S or export a copy. ' + message(e))
    status()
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
    agent?.refreshAccess()
    showStatus(sync, store, current(), local.busy)
  }
  function title() {
    $('#filename').textContent = selected
    $('#file').title = selected + ' · Note actions'
    document.title = selected
    void store.opened(selected).catch(() => notify('Could not save recent files in this browser.'))
    tree.draw()
  }
  function load(path: string) {
    selected = path
    outline.reset()
    cm.load(current())
    title()
    render()
    status()
  }
  function openNote(path: string, line?: number, column = 0) {
    if (!notes.has(path) || notes.get(path)?.deleted) return notify('Note no longer available')
    if (path !== selected) {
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
    } else if (!current() || current().deleted) load(list()[0]?.path ?? blank().path)
    else if (current().text !== old.text) load(selected)
    else tree.draw()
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
    if (store.failed.size) throw new Error('Resolve the local save failure before editing.')
    const active = changes.find((n) => n.path === selected)
    const action = store.commit(entry, ...changes)
    if (active?.deleted) {
      local.cancel()
      load(list()[0]?.path ?? blank().path)
    } else if (active) {
      cm.replaceText(active.text)
      render()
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
      void local.flush()
      const copy = { ...old, path, dirty: true, base: undefined, example: false }
      void store.apply(copy, { ...old, dirty: !!old.base, deleted: true }).catch(failSave)
      sync.edit()
      load(path)
      setTimeout(layout.focus)
    })
  }
  function remove() {
    const path = selected
    const original = current().text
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
      if (sync.busy || path !== selected || current().text !== original) {
        $('dialog p').textContent = 'Sync in progress or note changed. Check the note and try again.'
        return
      }
      void local.flush()
      const n = current()
      void store.apply({ ...n, dirty: !!n.base, deleted: true }).catch(failSave)
      load(list()[0]?.path ?? blank().path)
      sync.edit()
      dialog.close()
    }
  }
  const actions = fileActions(view, {
    current,
    list,
    command,
    html: live.html,
    add: (path, text) => add(availableName(path, new Set(notes.keys())), text),
  })
  $('#account').onclick = () => account(sync, store)
  $('#status').onclick = () => backupDetails(sync, store, openNote, status, failSave)
  $('#mode').onclick = () => command('togglevim')
  $('#new').onclick = () => command('new')
  $('#finder').onclick = () => command('open')
  $('#commands').onclick = () => command('commands')
  $('#settings').onclick = () => command('config')
  function timeline() {
    const path = selected
    void versions(sync, path, (text) =>
      add(availableName(path.slice(0, -3) + ' (restored).md', new Set(notes.keys())), text),
    )
  }
  function configure(patch: Partial<Settings>) {
    saveSettings(patch)
    appearance()
    cm.reconfigure()
    agent?.configure()
    tree.show(settings.sidebar, false)
    layout.update()
    render()
    layout.focus()
  }
  async function save() {
    const path = selected
    if (current().example) {
      Object.assign(current(), { example: false, dirty: true })
    }
    local.schedule(path)
    await local.flush(true)
    if (!sync.api && !store.failed.size) notify('Saved on this device')
    await sync.run(true, path)
  }
  function follow(href: string) {
    try {
      const base = 'https://local/' + selected.split('/').map(encodeURIComponent).join('/')
      const link = new URL(href, base)
      if (link.origin !== 'https://local') return notify('Use a relative link to a notebook file')
      const path = decodeURIComponent(link.pathname.slice(1))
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
      case 'repo': {
        const url = repositoryUrl(sync.repo)
        if (!url) return account(sync, store)
        window.open(url, '_blank', 'noopener,noreferrer')
        return
      }
      case 'trace':
        return agent?.trace()
      case 'instructions':
      case 'usage':
        return void agent?.open(name)
      case 'agent':
        return void agent?.open()
      case 'notes':
        return tree.show()
      case 'rename':
        return rename()
      case 'remove':
        return remove()
      case 'copy':
        return void actions.copyMarkdown()
      case 'import':
        return actions.upload()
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
        return actions.export(arg)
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
      if (
        !action ||
        (action === 'write' && e.target instanceof Element && e.target.closest('#chat-panel'))
      )
        return
      // Switch between pickers without taking shortcuts from forms or the picker navigation keys.
      const switchPicker = action === 'commands' || action === 'open'
      if (dialog.open && (!switchPicker || !dialog.querySelector('#picker'))) return
      const menu = $('#menu')
      if (menu.matches(':popover-open')) {
        if (!switchPicker) return
        menu.hidePopover()
      }
      e.preventDefault()
      e.stopPropagation()
      if (action === 'agent') {
        if (e.repeat) return
        if (e.target instanceof Element && e.target.closest('#chat')) return agent?.close()
      }
      command(action)
    },
    true,
  )
  // Let chat, pickers, menus and Vim handle Escape first. A control with
  // no Escape behavior (or the page body) must never strand keyboard focus.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
    if (dialog.open || $('#menu').matches(':popover-open') || view.hasFocus) return
    event.preventDefault()
    layout.focus()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      void local.flush()
      if (sync.dirty) void sync.run()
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
