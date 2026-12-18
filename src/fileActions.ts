import type { EditorView } from '@codemirror/view'
import type { Command } from './settings'
import { noteName, type Note } from './notebook'
import { dataUrl, exportNote } from './export'
import { $, dialog, dropdown, message, modal, notify, submit, type Item } from './ui'
import { hint } from './workspace'

let install: (Event & { prompt: () => Promise<void> }) | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install = e as typeof install
})
window.addEventListener('appinstalled', () => (install = undefined))

type Options = {
  current: () => Note
  list: () => Note[]
  command: (name: Command) => void
  html: () => Promise<string>
  add: (path: string, text: string) => void
  moveOrDelete: (note: Note, destination?: string) => void
  linked: () => boolean
}

export function fileActions(view: EditorView, options: Options) {
  const { current, list, command, html, add, moveOrDelete, linked } = options
  function rename() {
    const note = current()
    modal(
      'Rename note',
      '<form><label>File name<input name="name" required autocomplete="off"></label><p>Use a slash to move a note into a folder.</p><button type="submit" class="accent">Rename</button></form>',
    )
    const field = $<HTMLInputElement>('[name=name]')
    field.value = note.path
    field.setSelectionRange(0, note.path.length - 3)
    submit((data) => moveOrDelete(note, noteName(String(data.get('name')))))
  }
  function remove() {
    const note = current()
    modal(
      'Delete note?',
      '<form><p></p><div class="actions"><button type="button" id="cancel-delete" class="outline">Cancel</button><button type="submit" id="delete" class="danger">Delete note</button></div></form>',
    )
    $('#cancel-delete').onclick = () => dialog.close()
    $('#cancel-delete').focus()
    $('dialog p').textContent =
      'Remove ' +
      note.path +
      ' from this device' +
      (linked() ? ' and the private repository on the next sync' : '') +
      '?'
    submit(() => moveOrDelete(note))
  }
  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(current().text)
      notify('Markdown copied')
    } catch {
      notify('Clipboard unavailable. Use the Markdown export instead.')
    }
  }
  $('#import').onclick = () => $('#upload').click()
  const upload = $<HTMLInputElement>('#upload')
  upload.onchange = async () => {
    for (const file of upload.files ?? []) {
      try {
        const path = noteName(file.name.replace(/\.(txt|markdown)$/i, ''))
        add(path, await file.text())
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
      const path = current().path
      try {
        const src = await dataUrl(image)
        if (current().path === path) view.dispatch(view.state.replaceSelection('![Image](' + src + ')'))
      } catch (error) {
        notify(message(error))
      }
    },
    true,
  )
  async function output(format: string) {
    try {
      await exportNote(format, current(), list(), html)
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
  $('#file').onclick = () => {
    const menu: Item[] = [
      ['FilePlus2', 'New note', () => command('new'), hint('new')],
      ['FolderOpen', 'Find or create a note', () => command('open'), hint('open')],
      ['Search', 'Search note contents', () => command('grepnotes'), hint('grepnotes')],
      ['Upload', 'Import Markdown', () => upload.click(), hint('import')],
      ['Download', 'Export', exportsMenu, hint('export')],
      null,
      ['FilePenLine', 'Rename or move', () => command('rename'), hint('rename')],
      ['History', 'Version history', () => command('versions'), hint('versions')],
      null,
      ['Trash2', 'Delete note', () => command('remove'), hint('remove')],
    ]
    if (install) menu.push(null, ['ArrowDownToLine', 'Install editor', () => install?.prompt()])
    dropdown($('#file'), menu)
  }
  return {
    rename,
    remove,
    copyMarkdown,
    upload: () => upload.click(),
    export(format?: string) {
      if (format) void output(format)
      else exportsMenu()
    },
  }
}
