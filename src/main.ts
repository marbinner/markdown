import { EditorView } from '@codemirror/view'
import './style.css'
import {
  $,
  icon,
  setIcon,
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
import { account, versions } from './account'
import { returned } from './auth'
import { editor } from './editor'
import { exportNote, dataUrl } from './export'
import { files } from './files'
import { availableName, noteName, type Note } from './notebook'
import { preview } from './preview'
import { openStore } from './store'
import { Sync } from './sync'

const app = $('#app')
const small = matchMedia('(max-width:650px)')
if (localStorage.vim === undefined && matchMedia('(pointer:coarse)').matches) localStorage.vim = 'off'
const root = document.documentElement
const defaults = String.raw`\R = \mathbb{R}
\E = \mathbb{E}
\P = \mathbb{P}`
let macros = localStorage.macros ?? defaults
function theme(dark: boolean) {
  root.dataset.theme = dark ? 'dark' : 'light'
  setIcon($('#theme'), dark ? 'Sun' : 'Moon')
}
theme(
  localStorage.theme ? localStorage.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches,
)
$('#theme').onclick = () => {
  theme(root.dataset.theme !== 'dark')
  localStorage.theme = root.dataset.theme
}
function sizing() {
  if (localStorage.size) root.style.setProperty('--size', localStorage.size + 'px')
  if (localStorage.split) app.style.setProperty('--split', localStorage.split + '%')
}
sizing()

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
  const cm = editor($('#editor'), current(), {
    command,
    mode(mode) {
      $('#mode').textContent = mode.toUpperCase()
      $('#mode').classList.toggle('insert', mode === 'insert')
    },
    cursor(head, line, column) {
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
  const live = preview($('article'), view, notify)
  const tree = files(
    list,
    () => selected,
    (path) => openNote(path),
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
    live.update(current().text, macros)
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
    $('#account').setAttribute('aria-label', sync.api ? 'GitHub account' : 'Sign in with GitHub')
  }
  function title() {
    $('#filename').textContent = selected
    $('#file').title = selected + ' · Note actions'
    document.title = selected + ' — Folio'
    localStorage.lastNote = selected
    tree.draw()
  }
  function load(path: string) {
    selected = path
    cm.load(current())
    title()
    render()
    status()
    $('#paper').scrollTop = 0
  }
  function openNote(path: string) {
    if (path !== selected) {
      void flush()
      load(path)
      if (sync.dirty) void sync.run()
    }
    if (small.matches) layout('editor')
    else view.focus()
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
  function add(path: string, text: string) {
    const n = { path, text: text.replace(/\r\n?/g, '\n'), cursor: 0, dirty: true }
    void store.apply(n).catch(failSave)
    sync.edit()
    openNote(path)
  }
  function create(rename = false) {
    const old = current()
    modal(
      rename ? 'Rename note' : 'New note',
      `<form><label>File name<input name="name" placeholder="Calculus/Limits.md" required autocomplete="off"></label><p>Use a slash to create folders.</p><button type="submit" class="accent">${rename ? 'Rename' : 'Create note'}</button></form>`,
    )
    const field = $<HTMLInputElement>('[name=name]')
    if (rename) {
      field.value = selected
      field.select()
    }
    submit((data) => {
      const path = noteName(String(data.get('name')))
      if (notes.has(path)) throw new Error('That file already exists or has a pending deletion.')
      if (rename) {
        if (current() !== old || sync.busy)
          throw new Error('Sync in progress or note changed. Try again.')
        void flush()
        const copy = { ...old, path, dirty: true, base: undefined, example: false }
        void store.apply(copy, { ...old, dirty: !!old.base, deleted: true }).catch(failSave)
        sync.edit()
        load(path)
      } else add(path, '')
      tree.show(false)
      setTimeout(() => view.focus())
    })
  }
  function remove() {
    const path = selected
    modal('Delete note?', '<p></p><button id="delete" class="danger">Delete note</button>')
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
  function layout(value: string) {
    if (small.matches && value === 'split') value = 'editor'
    app.dataset.layout = value
    if (!small.matches) localStorage.layout = value
    for (const el of document.querySelectorAll<HTMLButtonElement>('button[data-layout]'))
      el.setAttribute('aria-pressed', String(el.dataset.layout === value))
    const full = value === 'preview'
    setIcon($('#expand'), full ? 'Minimize2' : 'Maximize2')
    $('#expand').title = full ? 'Return to editor' : 'Expand preview'
    $('#expand').setAttribute('aria-label', $('#expand').title)
    view.requestMeasure()
    if (!full && !small.matches) view.focus()
  }
  for (const el of document.querySelectorAll<HTMLButtonElement>('button[data-layout]'))
    el.onclick = () => layout(el.dataset.layout!)
  small.onchange = () => layout(small.matches ? 'editor' : localStorage.layout || 'split')
  $('#expand').onclick = () => layout(app.dataset.layout === 'preview' ? 'split' : 'preview')
  const resize = $('#resize')
  resize.onpointerdown = (e) => {
    resize.setPointerCapture(e.pointerId)
    const box = $('.panes').getBoundingClientRect()
    resize.onpointermove = (e) => {
      const amount = Math.min(75, Math.max(25, (100 * (e.clientX - box.left)) / box.width))
      app.style.setProperty('--split', amount + '%')
      localStorage.split = String(amount)
    }
    resize.onlostpointercapture = () => (resize.onpointermove = null)
  }
  resize.ondblclick = () => {
    localStorage.split = '50'
    sizing()
  }
  function indicators() {
    $('#wrap').setAttribute('aria-pressed', String(localStorage.wrap !== 'off'))
    $('#link').setAttribute('aria-pressed', String(live.enabled))
    setIcon($('#link'), live.enabled ? 'Link2' : 'Link2Off')
  }
  $('#link').onclick = () => {
    live.toggle()
    indicators()
  }
  $('#wrap').onclick = () => {
    localStorage.wrap = localStorage.wrap === 'off' ? 'on' : 'off'
    cm.reconfigure()
    indicators()
  }
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(current().text)
      notify('Markdown copied')
    } catch {
      notify('Clipboard unavailable. Use the Markdown export instead.')
    }
  }
  $('#mode').onclick = cm.toggle
  $('#new').onclick = () => create()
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
      await live.ready()
      await exportNote(format, current(), list(), $('article'))
    } catch (e) {
      notify(message(e))
    }
  }
  $('#export').onclick = () =>
    dropdown($('#export'), [
      ['FileCode2', 'Standalone HTML', () => output('html'), '.html'],
      ['FileDown', 'Print / Save as PDF', () => output('pdf'), '.pdf'],
      ['FileText', 'Markdown', () => output('md'), '.md'],
      null,
      ['Archive', 'All notes', () => output('zip'), '.zip'],
    ])
  function timeline() {
    const path = selected
    void versions(sync, path, (text) =>
      add(availableName(path.slice(0, -3) + ' (restored).md', new Set(notes.keys())), text),
    )
  }
  $('#file').onclick = () => {
    const menu: Item[] = [
      ['FilePlus2', 'New note', () => create(), 'Space n'],
      ['FolderOpen', 'Open note', () => tree.show(true), 'Space ff'],
      ['Upload', 'Import Markdown', () => upload.click()],
      null,
      ['FilePenLine', 'Rename or move', () => create(true)],
      ['History', 'Version history', timeline, 'Space h'],
      null,
      ['Trash2', 'Delete note', remove],
    ]
    if (install) menu.push(null, ['ArrowDownToLine', 'Install Folio', () => install?.prompt()])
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
  $('#keys').onclick = () =>
    modal(
      'Keyboard shortcuts',
      `
    <p>Use Space shortcuts in Vim normal mode. Press Esc to leave insert or visual mode.</p>
    <table>
      <tr><td>i / a / o</td><td>Insert / append / open line</td></tr>
      <tr><td>v / V / Ctrl v</td><td>Visual / line / block</td></tr>
      <tr><td>u / Ctrl r / .</td><td>Undo / redo / repeat</td></tr>
      <tr><td>/ / ?</td><td>Search forward / backward</td></tr>
      <tr><td>Space n / e</td><td>New note / toggle files</td></tr>
      <tr><td>Space ff / fg</td><td>Find file / search all notes</td></tr>
      <tr><td>Space z / p</td><td>Toggle editor / preview</td></tr>
      <tr><td>Space h / gf</td><td>History / follow Markdown link</td></tr>
      <tr><td>:w / Ctrl s</td><td>Save and request backup</td></tr>
      <tr><td>:q / :wq</td><td>Open files / save and open files</td></tr>
      <tr><td>:e name.md</td><td>Open or create a note</td></tr>
      <tr><td>:export html</td><td>Also accepts pdf, md or zip</td></tr>
    </table>`,
    )
  $('#settings').onclick = () => {
    modal(
      'Settings',
      String.raw`<form>
      <label class="row">Vim bindings<input type="checkbox" name="vim"></label>
      <label class="row">Relative line numbers<input type="checkbox" name="relative"></label>
      <label class="row">Dark mode<input type="checkbox" name="dark"></label>
      <label>Editor font size<input type="number" min="11" max="28" required name="size"></label>
      <label>Math macros<textarea rows="5" name="macros" autocapitalize="off" spellcheck="false"></textarea></label>
      <p>One per line, e.g. \R = \mathbb{R}. Settings are local to this browser.</p>
      <button type="submit" class="accent">Save settings</button></form>`,
    )
    $<HTMLInputElement>('[name=vim]').checked = localStorage.vim !== 'off'
    $<HTMLInputElement>('[name=relative]').checked = localStorage.relative === 'on'
    $<HTMLInputElement>('[name=dark]').checked = root.dataset.theme === 'dark'
    $<HTMLInputElement>('[name=size]').value = String(
      parseFloat(getComputedStyle($('#editor')).fontSize),
    )
    $<HTMLTextAreaElement>('[name=macros]').value = macros
    submit((data) => {
      const value = String(data.get('macros'))
      if (value.split('\n').some((line) => line.trim() && !/^\s*\\[a-zA-Z]+\s*=\s*.+$/.test(line)))
        throw new Error('Use one macro per line, e.g. \\R = \\mathbb{R}')
      localStorage.macros = macros = value
      if (data.has('vim') !== (localStorage.vim !== 'off')) cm.toggle()
      localStorage.relative = data.has('relative') ? 'on' : 'off'
      localStorage.size = String(data.get('size'))
      if (data.has('dark') !== (root.dataset.theme === 'dark')) $('#theme').click()
      sizing()
      cm.reconfigure()
      render()
    })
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
  $('article').onclick = (e) => {
    const anchor = (e.target as Element).closest('a')
    const href = anchor?.getAttribute('href')
    if (href && !/^(?:[a-z]+:|#|\/\/)/i.test(href)) {
      e.preventDefault()
      follow(href)
    }
  }
  function command(name: string, arg?: string) {
    switch (name) {
      case 'write':
        void save()
        break
      case 'wq':
        void save()
        tree.show(true)
        break
      case 'quit':
      case 'findnote':
        tree.show(true)
        break
      case 'grepnotes':
        tree.show(true, true)
        break
      case 'notes':
        tree.show()
        break
      case 'new':
        create()
        break
      case 'export':
        if (arg) void output(arg)
        else $('#export').click()
        break
      case 'preview':
        layout(app.dataset.layout === 'preview' ? 'split' : 'preview')
        break
      case 'zen':
        layout(app.dataset.layout === 'editor' ? 'split' : 'editor')
        break
      case 'versions':
        timeline()
        break
      case 'edit': {
        if (!arg) return tree.show(true)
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
      if (dialog.open) return
      if (e.key === 'Escape' && app.dataset.layout === 'preview') layout('split')
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        void save()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
        e.preventDefault()
        tree.show(true)
      }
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
  layout(small.matches ? 'editor' : localStorage.layout || 'split')
  indicators()
  title()
  render()
  status()
  if (current().cursor)
    view.dispatch({ effects: EditorView.scrollIntoView(current().cursor, { y: 'center' }) })
  await sync.init()
  try {
    const session = await returned()
    if (session) await sync.connect(session, true)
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
  if (!navigator.locks) return start()
  await navigator.locks.request(
    'folio:' + import.meta.env.BASE_URL,
    { ifAvailable: true },
    async (lock) => {
      if (!lock)
        return blocked('Folio is already open in this browser. Close the other tab to edit here safely.')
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
