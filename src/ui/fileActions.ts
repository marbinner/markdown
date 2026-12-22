import type { CoreCommand } from '../core/coreCommands'
import { moveLinks } from '../notebook/links'
import type { NoteText } from '../notebook/import'
import { noteName, type Note } from '../notebook/notebook'
import { exportNote } from '../render/export'
import { noteImport } from './importNotes'
import { $, actions, dialog, dropdown, message, modal, notify, submit, type Item } from './ui'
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
  notes: ReadonlyMap<string, Note>
  command: (name: CoreCommand) => void
  html: () => Promise<string>
  open: (path: string) => void
  addAll: (notes: NoteText[], open: string, restoring: boolean) => Promise<boolean>
  moveOrDelete: (note: Note, destination?: string, updateLinks?: boolean) => Promise<void>
  linked: () => boolean
}

export function fileActions(options: Options) {
  const { current, list, notes, command, html, open, addAll, moveOrDelete, linked } = options
  function rename() {
    const note = current()
    modal(
      'Rename or move',
      `<form><label>File name<input name="name" required autocomplete="off"></label><p>Use a slash to move a note into a folder.</p><label class="row" id="relink" hidden><span></span><input type="checkbox" name="links" checked></label>${actions('Rename')}</form>`,
    )
    const field = $<HTMLInputElement>('[name=name]')
    field.value = note.path
    field.setSelectionRange(0, note.path.length - 3)
    // Any new path will do here, to count the notes that link to the old one.
    const others = moveLinks(list(), note.path, note.path + '.moved')
    others.delete(note.path)
    if (others.size) {
      $('#relink').hidden = false
      $('#relink span').textContent =
        'Update links in ' + others.size + (others.size === 1 ? ' other note' : ' other notes')
    }
    submit((data) => moveOrDelete(note, noteName(String(data.get('name'))), data.has('links')))
  }
  function remove(note = current(), resume?: () => void) {
    modal(
      'Delete note?',
      '<form><p></p><div class="actions"><button type="button" id="cancel-delete" class="outline">Cancel</button><button type="submit" id="delete" class="danger">Delete note</button></div></form>',
    )
    $('#cancel-delete').onclick = () => dialog.close()
    if (resume)
      dialog.addEventListener(
        'close',
        () => {
          if (!dialog.open) resume()
        },
        { once: true },
      )
    $('#cancel-delete').focus()
    $('dialog p').textContent =
      'Remove ' +
      note.path +
      ' from this device' +
      (linked() ? ' and the private repository on the next sync' : '') +
      '? You can still get it back with Recover notes and drafts.'
    submit(() => moveOrDelete(note))
  }
  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(current().text)
      notify('Markdown copied')
    } catch {
      notify('The browser did not allow copying. Export the note as Markdown instead.')
    }
  }
  const imports = noteImport({ notes, open, save: addAll })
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
    const menu: (Item | false)[] = [
      ['FilePlus2', 'New note', () => command('new'), hint('new')],
      ['Search', 'Find or create a note', () => command('open'), hint('open')],
      ['TextSearch', 'Search in all notes', () => command('grepnotes'), hint('grepnotes')],
      ['Upload', 'Import notes or a ZIP', () => command('import'), hint('import')],
      imports.folders && ['FolderUp', 'Import a folder', () => command('import folder')],
      ['Download', 'Export', exportsMenu, hint('export')],
      null,
      ['FilePenLine', 'Rename or move', () => command('rename'), hint('rename')],
      ['History', 'Version history', () => command('versions'), hint('versions')],
      ['ArchiveRestore', 'Recover notes and drafts', () => command('recover')],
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
    import: imports.pick,
    export(format?: string) {
      if (format) void output(format)
      else exportsMenu()
    },
  }
}
